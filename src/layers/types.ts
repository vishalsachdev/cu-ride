export interface Point { readonly x: number; readonly z: number }
export type Stop = () => void;
export type Action = () => void | Promise<void>;
export interface Toolkit {
  travel?(at:Point, name:string, heading:number, wanted?:()=>boolean): Promise<boolean>;
  /** trips counts successful placements, even if the rider dismisses the loading screen. */
  readonly ride: Point & Readonly<{ speed: number; heading: number; time: number; trips: number }>;
  world(longitude: number, latitude: number): Point;
  /** Lend the ride another hour or weather. The rider's own sky comes back when the activity stops. */
  sky?(to: { hour?: number; weather?: 'clear' | 'overcast' | 'rain' }): void;
  marker(at: Point, color?: number): Stop;
  ring(at: Point, radius: number, color?: number): Stop;
  route(points: readonly Point[], color?: number): Stop;
  card(title: string, text: string, link?: string): Stop;
  prompt(text: string, announce?: boolean): void;
  sound(which?: 'bell' | 'chime', tower?: 'altgeld' | 'carillon'): void;
  frame(fn: (seconds: number) => void | Promise<void>): Stop;
  near(at: Point, radius: number, enter: Action, leave?: Action): Stop;
  bump(fn: Action): Stop;
  timer(seconds: number, fn: Action): Stop;
  choice(label: string, items: string[], select: (index: number) => void): void;
  best(key: string, value: number, display: string, by?: 'min' | 'max'): boolean;
  data<T>(name: string): Promise<T>;
}
export type Layer = (kit: Toolkit) => void | Stop | Promise<void | Stop>;
export interface Manifest {
  id: string; title: string; description: string; author: string;
  licence: string; sources: string[]; default: boolean;
}
export interface Entry extends Manifest { load(): Promise<{ default: Layer; url?: string }> }
