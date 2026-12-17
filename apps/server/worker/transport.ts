import { Server, Transport, parser } from 'engine.io';
import type { Socket } from 'engine.io';
import type { GameServer } from '../src/room';

const MAX_INPUT = 8192;
const utf8 = new TextEncoder();
const MAX_BACKLOG = 256 * 1024;
type EngineRequest = ConstructorParameters<typeof Socket>[3];
type PairRequest = EngineRequest & { peer: WebSocket };

/** Workers performs the HTTP upgrade. Engine.IO owns framing and heartbeats. */
class PairTransport extends Transport {
  private readonly peer: WebSocket;
  private drainTimer?: ReturnType<typeof setTimeout>;
  private blockedUntil = 0;

  constructor(req: PairRequest) {
    super(req);
    this.peer = req.peer;
    this.peer.addEventListener('message', this.receive);
    this.peer.addEventListener('close', this.closed);
    this.peer.addEventListener('error', this.failed);
    this.writable = true;
  }

  override get name() {
    return 'websocket';
  }

  private readonly receive = ({ data }: { data: unknown }) => {
    if (typeof data !== 'string' || data.startsWith('b')) {
      this.finish(1003, 'Text frames only');
      return;
    }
    // A UTF-16 code unit uses at most three UTF-8 bytes. Skip re-encoding normal inputs.
    if (
      data.length > MAX_INPUT ||
      (data.length * 3 > MAX_INPUT && utf8.encode(data).length > MAX_INPUT)
    ) {
      this.finish(1009, 'Message too large');
      return;
    }
    this.onData(data);
  };

  override send(packets: parser.Packet[]) {
    this.writable = false;
    try {
      for (const packet of packets) {
        parser.encodePacket(packet, false, (frame) => {
          if (typeof frame !== 'string') throw Error('Unexpected binary packet');
          this.peer.send(frame);
        });
      }
    } catch {
      queueMicrotask(this.failed);
      return;
    }
    // Match ws.send's asynchronous completion. Closing in the middle of a
    // namespace's connect packet would skip Socket.IO's disconnect handlers.
    queueMicrotask(() => {
      if (this.readyState !== 'open') return;
      this.emit('drain');
      this.resume();
    });
  }

  private readonly resume = () => {
    if (this.readyState !== 'open') return;
    // Socket.IO skips volatile snapshots while writable is false. Disconnect a
    // stalled peer before reliable commands can build up indefinitely.
    if (
      this.peer.bufferedAmount > MAX_BACKLOG ||
      (this.blockedUntil !== 0 && Date.now() >= this.blockedUntil)
    ) {
      this.finish(1013, 'Slow connection');
    } else if (this.peer.bufferedAmount > MAX_BACKLOG / 4) {
      this.blockedUntil ||= Date.now() + 2000;
      this.drainTimer = setTimeout(this.resume, 25);
    } else {
      this.blockedUntil = 0;
      this.writable = true;
      this.emit('ready');
    }
  };

  private readonly closed = () => this.finish(1000, '');
  private readonly failed = () => this.finish(1011, 'WebSocket error');

  private finish(code: number, reason: string) {
    if (this.readyState === 'closed') return;
    this.writable = false;
    clearTimeout(this.drainTimer);
    this.peer.removeEventListener('message', this.receive);
    this.peer.removeEventListener('close', this.closed);
    this.peer.removeEventListener('error', this.failed);
    try {
      this.peer.close(code, reason);
    } finally {
      this.onClose();
    }
  }

  override doClose(done?: () => void) {
    this.closed();
    done?.();
  }
}

class PairEngine extends Server {
  // WebSocketPair replaces the Node HTTP upgrade listener and ws.Server.
  protected override init() {}

  protected override createTransport(_name: string, req: PairRequest): Transport {
    return new PairTransport(req);
  }

  accept(request: Request, url: URL, peer: WebSocket) {
    // Only this metadata is read by Engine.IO and Socket.IO for WS handshakes.
    const metadata = {
      _query: { EIO: '4', transport: 'websocket' },
      headers: { origin: request.headers.get('origin') ?? '' },
      url: url.pathname,
      connection: {
        remoteAddress: request.headers.get('cf-connecting-ip') ?? '',
        encrypted: url.protocol === 'https:',
      },
      peer,
    } as unknown as PairRequest;
    const reject = () => peer.close(1011, 'Handshake failed');
    void this.handshake('websocket', metadata, reject).catch(reject);
  }
}

export function createTransport(io: GameServer): (request: Request) => Response {
  const engine = new PairEngine({
    transports: ['websocket'],
    allowUpgrades: false,
    maxHttpBufferSize: MAX_INPUT,
  });
  io.bind(engine);
  return (request) => {
    const url = new URL(request.url);
    const q = url.searchParams;
    if (
      request.method !== 'GET' ||
      !/^\/socket\.io\/?$/.test(url.pathname) ||
      request.headers.get('upgrade')?.toLowerCase() !== 'websocket' ||
      q.getAll('EIO').length !== 1 ||
      q.get('EIO') !== '4' ||
      q.getAll('transport').length !== 1 ||
      q.get('transport') !== 'websocket' ||
      q.has('sid') ||
      q.has('b64')
    ) {
      return new Response('Expected an Engine.IO v4 WebSocket handshake.', { status: 400 });
    }
    const pair = new WebSocketPair();
    pair[1].accept();
    engine.accept(request, url, pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  };
}
