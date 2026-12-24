import type * as THREE from 'three';
/** World frame: metres, origin at Alma Mater, +x east, +z SOUTH, +y up. Tiles are 256 m squares keyed "tx_tz". */
export interface BuildingRec { i: number; /** ring, cm, tile-local x,z pairs, CCW */ p: number[]; o?: number[][]; /** eave (or flat roof) height, m */ h: number; /** ground elevation, m */ y: number; c: string; /** measured roof colour, 0-255 */ k: [number, number, number]; /** 0 flat, 1 gable, 2 hip */ r?: 0 | 1 | 2; rh?: number; ra?: number; n?: string; l?: number; m?: string; fc?: string; rs?: string; pt?: 1; mu?: 1 }
export type PropRec = [kind: string, x: number, z: number, tags?: Record<string, string>];
export interface TileMeta { x: number; z: number; base: number; sy?: [number, number, number, number][]; b: BuildingRec[]; p: PropRec[]; f?: (string | number)[][] }
export interface TileData {
  /** wild grass mask, 1 m cells like sf */ wg?: Uint8Array;
  /** false once unloaded: after any await in onTile, stop if (!t.live) */ live: boolean; /** true when every system has finished this tile; the far city hands over then */ done: boolean;
  key: string; tx: number; tz: number; /** world origin of the tile corner */ ox: number; oz: number; meta: TileMeta;
  /** ground: positions u16 cm (x, y-base, z), layer per vertex, index */ gp: Uint16Array; gl: Uint8Array; gi: Uint16Array | Uint32Array;
  /** 256x256 surface class per metre, row = z */ sf: Uint8Array;
  /** kerb segments u16 cm x0,z0,x1,z1; low side on the left */ kb?: Uint16Array;
  /** road paint: positions, index, colour 0 white 1 yellow 2 crosswalk */ mp?: Uint16Array; mi?: Uint16Array | Uint32Array; mc?: Uint8Array;
  /** trees u16 x6: x cm, z cm, height cm, crown radius cm, species index+1 into index.species (0 unknown), flags (1 needleleaf, 2 surveyed) */ tr?: Uint16Array;
}
export interface CityIndex { tile: number; x0: number; z0: number; x1: number; z1: number; lat0: number; lon0: number; layers: Record<string, number>; low: number[]; kerb: number; species: string[] }
export interface Heights { /** terrain, no kerb */ at(x: number, z: number): number }
export interface Env { /** hours 0-24 */ hour: number; sunDir: THREE.Vector3; /** 0 day .. 1 night */ night: number; sunColor: THREE.Color; /** wetness of the surfaces and rain in the air, 0 dry .. 1 rain */ wet: number; /** closed cloud cover 0 clear .. 1 overcast; the sky reads max(cloud, wet) so ?wet= alone still gives a rain sky */ cloud?: number }
export interface Player { pos: THREE.Vector3; heading: number; speed: number; steer: number; lean: number; pitch: number; cadence: number; surface: number }
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export interface Ctx {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer; index: CityIndex; heights: Heights; env: Env; player: Player;
  tiles: Map<string, TileData>; quality: Quality; /** near ring radius in tiles */ radius: number; time: number;
  /** surface class and height at a world point (kerb included) */ surfaceAt(x: number, z: number): number; groundAt(x: number, z: number): number;
  /** solid things: systems add circles (x,z,r) or segments per tile; the bike and people read them */ solids: Solids;
  /** shared shader time etc. */ uniforms: { uTime: { value: number }; uNight: { value: number }; uWind: { value: number } };
  /** First uploads completed by the end of the previous draw. */
  uploads?: { ready(o: THREE.Object3D): boolean; readonly frame: number; readonly through: number };
  /** landmarks near the camera whose wanted level is not on screen yet */ heroPending?: number;
  /** BuildingRec.i numbers (stable per data build) that a landmark replaces; the buildings system skips them */ hidden: Set<number>;
  /** render hook: post.ts replaces it; main calls it once per frame */ render(dt: number): void; /** viewport resize, called by main */ resize(w: number, h: number): void;
  /** Select a surface independently of the rider's old location. NaN means terrain. */
  placementDeck?(x: number, z: number, fromY?: number, way?: string): number;
  /** The bike's confirmed place while travel lends `player.pos` to the streamer: links that bring a ride back use this one. */
  confirmed?: THREE.Vector3;
  inputScreen?(): 'ride' | 'title' | 'map' | 'panel' | 'photo' | 'travel';
  travel?(x:number,z:number,name:string,heading?:number,current?:()=>boolean): Promise<boolean>;
  placeBike?(p: { x: number; z: number; y?: number; heading: number; ok: boolean }): boolean;
  /** True only between opening the title and Start or Continue. */ awaitingStart?: boolean;
  /** paused by menus or photo mode: world keeps drawing, bike input stops */ paused: boolean;
  emit(ev: string, data?: unknown): void; on(ev: string, f: (d: any) => void): void;
}
export interface Solids { addCircles(tile: string, owner: string, a: number[]): void; addSegments(tile: string, owner: string, a: number[]): void; remove(tile: string, owner?: string): void; /** pushes a disc out of solids; returns contact normal or null */ resolve(p: { x: number; z: number }, r: number): { nx: number; nz: number; depth: number } | null }
/** Every feature is a System. Tile hooks are called near-first, budgeted; heavy work belongs in a worker. */
export interface System { name: string; init?(): Promise<void> | void; onTile?(t: TileData): void | Promise<void>; offTile?(t: TileData): void; update?(dt: number): void; dispose?(): void }
