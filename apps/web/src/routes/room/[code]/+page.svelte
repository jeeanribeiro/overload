<script lang="ts">
  import Game from '#lib/ui/Game.svelte';
  import { page } from '$app/state';
</script>

{#key page.params.code}<Game invitation={page.params.code} />{/key}
