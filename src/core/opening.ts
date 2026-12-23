import type { Ctx } from './types';

// Include a full bounding circle and a generous camera/overhang margin. The
// first camera pose isn't available until the bike's first update.
export function outsideOpeningView(ctx: Ctx, x: number, z: number, radius: number) {
  if (!ctx.awaitingStart) return false;
  const { pos, heading } = ctx.player;
  const dx = x - pos.x, dz = z - pos.z, sin = Math.sin(heading), cos = Math.cos(heading);
  const forward = dx * sin - dz * cos, side = Math.abs(dx * cos + dz * sin);
  const slope = Math.tan(ctx.camera.fov * Math.PI / 360) * ctx.camera.aspect;
  return side - slope * forward > (radius + 64) * Math.hypot(1, slope);
}
