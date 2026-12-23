import type { Point } from '../types';
import type { Who } from './cast';
/**
 * "Ten Boxes". All people are invented. Every fact about a place is in public/data/discover.json or on the map (docs/STORY.md lists them).
 * {go} {stop} {bell} {map} become the words for keys or touch. A card holds at most 25 words (tools/story_check.mjs).
 */
export type Line = readonly [Who, string];
export interface Ride {
  to: Point; r: number; goal: string;
  /** must come to rest inside the ring */ stop?: boolean;
  /** ride through these first */ via?: Point[];
  /** last metres on a mapped way the planner does not offer */ tail?: Point[];
  /** no line on the ground: the rider reads the map */ map?: boolean;
  /** a place for slow riding, metres per second */ easy?: number;
  /** said on the way, at this share of the ride */ way?: readonly (readonly [number, ...Line])[];
  /** the clock runs from the first to the second hour with the distance ridden */ hours?: readonly [number, number];
}
export type Step =
  | { say: readonly Line[] }
  | { ride: Ride }
  | { race: Ride & { seconds: number }; won: readonly Line[]; late: readonly Line[] }
  | { box: string; note: string };
export interface Stand { who: Exclude<Who, 'dot'>; x: number; z: number; face: number }
export interface Chapter { title: string; place: string; start: Point; heading: number; hour: number; weather: 'clear' | 'overcast' | 'rain'; people: Stand[]; steps: Step[] }
const at = (x: number, z: number): Point => ({ x, z });

export const chapters: Chapter[] = [
  {
    title: 'Ten Boxes', place: 'Illinois Terminal', start: at(-1064, -699), heading: 120, hour: 13, weather: 'clear',
    people: [{ who: 'wendell', x: -1055.5, z: -687, face: 320 }, { who: 'abara', x: -746.4, z: -394, face: 320 }],
    steps: [
      { say: [
        ['wendell', 'You must be the one with the ten boxes. Your Aunt Dot posted them last week. Lovely handwriting.'],
        ['wendell', 'Terrible addresses. This one says, "To the water that walks through town." So I left it by the creek.'],
        ['wendell', 'The bicycle was easy. She wrote STATION on it, very large.'],
      ] },
      { ride: { to: at(-1004, -678), r: 7, stop: true, goal: 'Ride to the ring, then stop in it', way: [[0, 'wendell', '{go} to go. {stop} to stop. Do both once, where I can see you.']] } },
      { say: [['wendell', 'You can go and you can stop. The rest is only streets. Follow the orange line to your creek.']] },
      { ride: { to: at(-749.7, -400), r: 7, stop: true, goal: 'Follow the orange line to the creek', way: [
        [.25, 'dot', 'If you lose the line, stop and look around. The town will wait. It is good at that.'],
        [.7, 'dot', 'People walk here too. Give them more room than they need.'],
      ] } },
      { say: [
        ['abara', 'Are you the water that walks through town? No? Then you have come for the box.'],
        ['abara', 'The creek goes under a street here and comes up on the other side. Your aunt describes it well.'],
        ['abara', 'I sit here most afternoons. Nobody ever sent me a box before. I almost opened it.'],
      ] },
      { box: 'A pair of gloves', note: 'Gloves, for stopping. Your hands do the work, so be polite to them. Next box: "To the lady with open arms."' },
    ],
  },
  {
    title: 'The Lady with Open Arms', place: 'the creek', start: at(-749.7, -400), heading: 175, hour: 13.6, weather: 'clear',
    people: [{ who: 'abara', x: -746.4, z: -394, face: 320 }, { who: 'marisol', x: -26, z: -31.5, face: 250 }],
    steps: [
      { say: [
        ['abara', 'Open arms? That is the statue at Green and Wright. Take the creek path first, then Green Street, going east.'],
        ['abara', 'Green Street has a bike lane. The cars have their line, and you have yours.'],
      ] },
      { ride: { to: at(-612, -112), r: 9, goal: 'Follow the creek path south', way: [[.35, 'dot', 'A creek path has no engines on it. Enjoy that. Then keep right.']] } },
      { ride: { to: at(-452, -42.2), r: 8, stop: true, goal: 'Take the bike lane. Stop before the light at Fourth Street', way: [[.3, 'dot', 'Stay in your lane, and stay out of the reach of car doors.']] } },
      { say: [['dot', 'A red light is a rest that nobody can blame you for. On green, look both ways, then go.']] },
      { ride: { to: at(-30.5, -28.5), r: 8, stop: true, goal: 'Green Street, east to the statue', way: [[.4, 'dot', 'You will know her. She has been standing there with her arms out, in all weathers.']] } },
      { say: [
        ['marisol', 'Are you the ten boxes? This one says, "To the lady with open arms." She is bronze, so I signed for her.'],
        ['marisol', 'I am Marisol. Third week here. I still practice looking as if I know the way.'],
        ['marisol', 'She is called Alma Mater. The two behind her, shaking hands, are Learning and Labor. I am often short of both.'],
      ] },
      { box: 'A bell', note: 'A bell of your own. Ring it early and kindly, before anybody has to jump. Next box: "To the middle of the big lawn."' },
    ],
  },
  {
    title: 'The Big Lawn', place: 'Alma Mater', start: at(-30.5, -28.5), heading: 200, hour: 14.4, weather: 'clear',
    people: [{ who: 'marisol', x: -26, z: -31.5, face: 250 }, { who: 'priya', x: 104, z: 211.5, face: 300 }],
    steps: [
      { say: [
        ['marisol', 'The big lawn is the Main Quad. A bike path crosses it. The narrow walks belong to feet.'],
        ['marisol', '{bell} for the bell. Slow down, ring once, say thanks. It works on nearly everyone.'],
      ] },
      { ride: { to: at(-46, 210.5), r: 9, goal: 'Around the block to the bike path', way: [[.05, 'dot', 'On your left is a stone building with a tower. A library in 1897, then a law school, and mathematics since 1955.'],
        [.4, 'dot', 'Part of Wright Street runs one way, against you. So you go around the block. Bicycles have to be polite too.']] } },
      { ride: { to: at(100, 208), r: 7, stop: true, easy: 5.4, goal: 'Cross the lawn gently. Stop in the middle', way: [[.3, 'dot', 'Slow is not late. Slow is how you find out what the trees are doing.']] } },
      { say: [
        ['priya', 'I watched you come across. Nobody spilled anything. That is a good crossing.'],
        ['priya', 'I am Priya. I study soil. This lawn has been stepped on more than any soil I know.'],
        ['priya', 'See the round hall at the south end? In 1907 its echo spoiled the first concerts. Physicists had to come and help.'],
      ] },
      { box: 'A paper map', note: 'A paper map. Nothing on it moves except you. Next box: "To the house with more than one stage."' },
    ],
  },
  {
    title: 'A Paper Map', place: 'the Main Quad', start: at(100, 208), heading: 90, hour: 15.2, weather: 'overcast',
    people: [{ who: 'priya', x: 104, z: 211.5, face: 300 }, { who: 'june', x: 400, z: 201.2, face: 280 }],
    steps: [
      { say: [
        ['priya', 'More than one stage? The Krannert Center. It is east of here. No line on the ground this time.'],
        ['priya', '{map} for the map. Find Krannert, find yourself, and choose your own streets between the two.'],
      ] },
      { ride: { to: at(395.5, 203.7), r: 6, stop: true, map: true, goal: 'Find the Krannert Center, on Goodwin Avenue', way: [[.4, 'dot', 'A wrong turn is only a street you were going to meet later.']] } },
      { say: [
        ['june', 'You found us. The streets you came by are yours now. That is how it works.'],
        ['june', 'I am June. I paint scenery. Forests, palaces, and once a very good fog.'],
        ['june', 'They take quiet seriously here. The noisy cooling machines first went on the roof of another building. I admire that.'],
      ] },
      { box: 'A rain cape', note: 'A rain cape. Put it on before you need it. Next box: "To the street with a roof, in Urbana."' },
    ],
  },
  {
    title: 'The Street with a Roof', place: 'the Krannert Center', start: at(395.5, 203.7), heading: 0, hour: 15.9, weather: 'rain',
    people: [{ who: 'june', x: 400, z: 201.2, face: 280 }, { who: 'lou', x: 1782.5, z: -192, face: 295 }],
    steps: [
      { say: [
        ['june', 'A street with a roof is Lincoln Square, in downtown Urbana. And here comes the rain, right on cue.'],
        ['june', 'Wet roads hold you less. Brake early, turn gently, and let the hurry go past you.'],
      ] },
      { ride: { to: at(890, -81), r: 6, stop: true, goal: 'Green Street, east. Brake early and stop in the small ring', way: [
        [.3, 'dot', 'I always liked this town in the rain. Everybody stands under the same tree and talks.'],
        [.8, 'dot', 'Brake now, a little. Then a little more. That is the whole secret.'],
      ] } },
      { say: [['dot', 'If you stopped in the ring, well done. If you stopped after it, now you know how long wet is.']] },
      { ride: { to: at(1777.5, -194.5), r: 6, stop: true, goal: 'On to downtown Urbana', way: [
        [.3, 'dot', 'At Wright Street, East Green became West Green. Champaign ends there and Urbana begins. Nobody stamps your passport.'],
        [.75, 'dot', 'Almost there. Think of dry socks.'],
      ] } },
      { say: [
        ['lou', 'You are soaked. Good, now you have been introduced to the weather. I am Lou. I bake.'],
        ['lou', 'This mall opened in 1964, joined to a hotel from the 1920s. On a day like today I see the point.'],
      ] },
      { box: 'Dry socks', note: 'Dry socks. There was also cake, but I know myself. Next box: "To the lake named like a chandelier."' },
    ],
  },
  {
    title: 'Crystal Lake', place: 'downtown Urbana', start: at(1777.5, -194.5), heading: 0, hour: 17.1, weather: 'clear',
    people: [{ who: 'lou', x: 1782.5, z: -192, face: 295 }, { who: 'teo', x: 1362.5, z: -1077, face: 200 }],
    steps: [
      { say: [
        ['lou', 'Named like a chandelier? Crystal Lake, a few minutes north. Take this loaf. Dot forgot lunch.'],
        ['lou', 'The rain is leaving, so you may as well chase it.'],
      ] },
      { ride: { to: at(1650, -851.6), r: 10, goal: 'North on Broadway to the lake path', way: [[.5, 'dot', 'After rain, ride around the wide puddles. Some of them are deep and none of them will say so.']] } },
      { say: [['dot', 'Look at the lake from two sides. One side of anything is only a rumor.']] },
      { ride: { to: at(1357, -1080), r: 8, stop: true, goal: 'Round to the far side of the lake', way: [[.35, 'dot', 'I learned to ride beside water. It gives you a very good reason to steer.']] } },
      { say: [
        ['teo', 'Shh. A heron.'],
        ['teo', 'No. A stick. That stick has fooled me since spring.'],
        ['teo', 'I am Teo. I count birds, for fun. Today I have eleven, and one of them may be a bag.'],
      ] },
      { box: 'A lamp', note: 'A lamp. It wakes up by itself when the light goes. Next box: "To the small house that watches stars."' },
    ],
  },
  {
    title: 'The Lamp', place: 'Crystal Lake Park', start: at(1357, -1080), heading: 165, hour: 18.1, weather: 'clear',
    people: [{ who: 'teo', x: 1362.5, z: -1077, face: 200 }, { who: 'kit', x: 230.7, z: 497, face: 65 }],
    steps: [
      { say: [
        ['teo', 'Stars? The old Observatory, on campus. It is the longest ride you have had today. Find a pace you can talk at.'],
        ['teo', 'The sun is nearly down. See, and be seen. Take half of my bird list, for luck.'],
      ] },
      { ride: { to: at(233, 500), r: 8, stop: true, goal: 'The long way back to campus, at dusk', hours: [18.1, 18.85], way: [
        [.12, 'dot', 'Dusk is when drivers see least and are surest of themselves. Leave room.'],
        [.35, 'dot', 'I used to ride home at this hour with my hands in my pockets. Do not do that.'],
        [.55, 'dot', 'Watch the windows come on. Every one of them is somebody asking what is for dinner.'],
        [.8, 'dot', 'You have not looked at the time for a while. That is the good part of a long ride.'],
      ] } },
      { say: [
        ['kit', 'There you are! I am Kit. I run, you ride, we will get along.'],
        ['kit', 'This little house is from 1896. In 1907 somebody here began to measure starlight with electricity. I can barely charge my phone.'],
      ] },
      { box: 'A stopwatch', note: 'A stopwatch. You will know what to do with it, and so will whoever hands it to you. Next box: "To the tall bells."' },
    ],
  },
  {
    title: 'Fifty-five Seconds', place: 'the Observatory', start: at(233, 500), heading: 180, hour: 18.95, weather: 'clear',
    people: [{ who: 'kit', x: 230.7, z: 497, face: 65 }, { who: 'kit', x: 106, z: 755.5, face: 60 }],
    steps: [
      { say: [
        ['kit', 'The tall bells are the tower on the South Quad. 185 feet of it. Your box is there. I hid it. Obviously.'],
        ['kit', 'Race the chimes! Bike path all the way, fifty-five seconds. If you lose, the bells are very nice about it.'],
        ['kit', 'The clock starts when you do.'],
      ] },
      { race: { to: at(108, 750.2), r: 7, goal: 'Beat the chimes to the bell tower', seconds: 55 },
        won: [['kit', 'You beat the bells! Fifty-five was supposed to be hard. I will have words with somebody.']],
        late: [['kit', 'The bells win. They have been practicing for years, and they do not even have wheels.']] },
      { say: [['kit', 'How did I get here first? I run. Also, I know a shortcut. Mostly the shortcut.']] },
      { box: 'An empty flask', note: 'An empty flask. Somebody will fill it. Next box: "To the two hundred pillars."' },
    ],
  },
  {
    title: 'Two Hundred Pillars', place: 'the bell tower', start: at(108, 750.2), heading: 270, hour: 19.6, weather: 'clear',
    people: [{ who: 'kit', x: 106, z: 755.5, face: 60 }, { who: 'sam', x: -844, z: 1171.6, face: 270 }],
    steps: [
      { say: [['kit', 'Pillars? The stadium. Two hundred columns, and most of them carry a name. I go quiet there. You will see.']] },
      { ride: { to: at(-848, 1174), r: 5, stop: true, goal: 'West to First Street, then left on the walk that faces the stadium', via: [at(-870.5, 1150)], tail: [at(-870.5, 1150), at(-870, 1166), at(-867.5, 1172), at(-862, 1174), at(-848, 1174)], way: [
        [.2, 'dot', 'Same streets, fewer opinions. That is why I like them at night.'],
        [.65, 'dot', 'Your lamp shows you the road. It also tells the road about you.'],
      ] } },
      { say: [
        ['sam', 'Evening. I am Sam. I work nights, so this is my morning.'],
        ['sam', 'The names are people from Illinois who died in the First World War. I read one every shift. That way they get read.'],
        ['sam', 'Give me the flask. People who work nights know where the good coffee is.'],
      ] },
      { box: 'A key and an alarm clock', note: 'A key to your room, and an alarm clock set for six. Do not argue. Last box: "To the pond that gets up early."' },
    ],
  },
  {
    title: 'First Light', place: 'Florida Avenue, the next morning', start: at(774.5, 1300), heading: 180, hour: 7.2, weather: 'clear',
    people: [
      { who: 'sam', x: 771.5, z: 1305, face: 0 },
      { who: 'wendell', x: 978.5, z: 1914, face: 170 }, { who: 'abara', x: 976, z: 1917.5, face: 130 }, { who: 'marisol', x: 989, z: 1917.5, face: 230 },
      { who: 'priya', x: 990.5, z: 1914.8, face: 230 }, { who: 'june', x: 975.5, z: 1913, face: 150 }, { who: 'lou', x: 991.5, z: 1919, face: 250 },
      { who: 'teo', x: 996.5, z: 1912.5, face: 0 }, { who: 'kit', x: 988, z: 1921.5, face: 270 },
    ],
    steps: [
      { say: [
        ['sam', 'Six, as ordered. Here is your flask. It is full.'],
        ['sam', 'The pond is in the Arboretum, straight down this path. Go on ahead. I walk slowly after a shift.'],
      ] },
      { ride: { to: at(983.3, 1921), r: 7, stop: true, goal: 'South to the pond in the Arboretum', via: [at(1015, 2099)],
        tail: [at(1020.8, 2099.4), at(1008.4, 2088.1), at(1004.5, 2070.7), at(993.9, 2039), at(975.7, 1991), at(973.6, 1974.1), at(979.7, 1932.8), at(983.3, 1921)], way: [
          [.1, 'dot', 'Good morning. If you are reading this, the clock worked.'],
          [.4, 'dot', 'You came with one bicycle and no idea. Look how much of that you still need.'],
          [.8, 'dot', 'Slowly now. It is quiet in there, and somebody has been up since five.'],
        ] } },
      { say: [
        ['wendell', 'Morning. Your aunt sent me nine cards to deliver. Good addresses, all nine. They said, "Bring yourself to the pond."'],
        ['abara', 'I brought two chairs. The second is for whoever arrives last. I believe that is you.'],
        ['marisol', 'I found it without asking anybody. Well. One person.'],
        ['teo', 'Heron. A real one. Nobody move.'],
      ] },
      { box: 'Ten cups', note: 'Ten cups. I have never written a wrong address in my life. I only wanted you to have to ask.' },
    ],
  },
];
export const farewell: Line = ['dot', 'Sit. Pour. After that, ride wherever you like. You know people there.'];
