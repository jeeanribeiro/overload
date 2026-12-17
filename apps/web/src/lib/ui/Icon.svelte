<script lang="ts">
  const paths = {
    play: 'M7 4.7Q7 3 8.6 4L20 11Q21.4 12 20 13L8.6 20Q7 21 7 19.3Z',
    add: 'M12 5V19M5 12H19',
    join: 'M13 4H20V20H13M4 12H15M10 7L15 12L10 17',
    leave: 'M11 4H4V20H11M9 12H21M16 7L21 12L16 17',
    close: 'M5 5L19 19M19 5L5 19',
    sound: 'M3 9H7L12 5V19L7 15H3ZM16 8Q20 12 16 16M19 5Q26 12 19 19',
    mute: 'M3 9H7L12 5V19L7 15H3ZM16 9L22 15M22 9L16 15',
    settings:
      'M3 6H8M13 6H21M3 18H14M19 18H21M8 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M14 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
    help: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M9 9C9 5 16 5 15 9C15 11 12 11 12 13M12 17h.01',
    rank: 'M6 3H18V8Q18 15 12 15Q6 15 6 8ZM6 5H2Q2 12 7 12M18 5H22Q22 12 17 12M12 15V20M7 21H17',
    edit: 'M4 15L16 3Q17 2 18 3L21 6L9 19L3 21ZM14 6L18 10',
    pilot:
      'M12 3V6M10 3H14M6 7H18Q21 7 21 10V16Q21 19 18 19H6Q3 19 3 16V10Q3 7 6 7ZM8 12V14M16 12V14M1 12V15M23 12V15',
    graph: 'M2 13H6L10 4L14 20L18 11H22',
    copy: 'M8 8H21V21H8ZM4 16H3V3H16V4',
    shield: 'M12 2L21 6V11Q21 18 12 22Q3 18 3 11V6ZM8 11L11 14L16 9',
    pulse:
      'M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M7 7Q3 12 7 17M17 7Q21 12 17 17M4 4Q-3 12 4 20M20 4Q27 12 20 20',
    dash: 'M3 5L10 12L3 19M12 5L19 12L12 19',
    left: 'M15 5L8 12L15 19',
    right: 'M9 5L16 12L9 19',
    warning: 'M10 4Q12 1 14 4L22 19Q23 21 20 21H4Q1 21 2 19ZM12 9V13M12 17H12.01',
    again: 'M4 10A8.5 8.5 0 1 1 5 17M4 4V10H10',
    minus: 'M5 12H19',
    menu: 'M4 6H20M4 12H20M4 18H20',
  };
  let { name, size = 22 }: { name: keyof typeof paths; size?: number } = $props();
</script>

<svg
  aria-hidden="true"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={name === 'play' ? 'currentColor' : 'none'}
  stroke="currentColor"
  stroke-linecap="round"
  stroke-linejoin="round"
  stroke-width={name === 'dash' ? 3.5 : 2.35}><path d={paths[name]} /></svg
>
