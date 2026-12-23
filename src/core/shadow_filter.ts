import * as THREE from 'three';
/** three.js softens shadows with five taps turned by a per-pixel noise: a dotted screen on every soft shadow. Instead four fixed hardware taps
 * weighted as a cubic B-spline (4 x 4 texels): the same softness, no pattern, one tap less. Call before any program is built. ?pcf=noise keeps the old filter for comparison. */
export function smoothShadows() {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('pcf') === 'noise') return;
  const C = THREE.ShaderChunk as Record<string, string>, src = C.shadowmap_pars_fragment;
  const a = src.indexOf('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;'), end = ') * 0.2;', b = src.indexOf(end, a);
  if (a < 0 || b < 0 || b - a > 1200) { if (!src.includes('B-spline')) console.warn('shadow filter: three.js text changed, old filter kept'); return; }
  C.shadowmap_pars_fragment = src.slice(0, a) + `// cubic B-spline from four bilinear comparisons
				vec2 st = shadowCoord.xy * shadowMapSize - 0.5, f = fract( st ), f1 = 1.0 - f; st -= f;
				vec2 w0 = f1 * f1 * f1 / 6.0, w3 = f * f * f / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * ( 2.0 - f );
				vec2 g0 = w0 + w1, g1 = 1.0 - g0, h0 = ( st - 0.5 + w1 / g0 ) * texelSize, h1 = ( st + 1.5 + w3 / g1 ) * texelSize;
				shadow = g0.y * ( g0.x * texture( shadowMap, vec3( h0, shadowCoord.z ) ) + g1.x * texture( shadowMap, vec3( h1.x, h0.y, shadowCoord.z ) ) )
					+ g1.y * ( g0.x * texture( shadowMap, vec3( h0.x, h1.y, shadowCoord.z ) ) + g1.x * texture( shadowMap, vec3( h1, shadowCoord.z ) ) );` + src.slice(b + end.length);
}
