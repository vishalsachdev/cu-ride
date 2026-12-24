import { NOISE } from '../core/textures';
import { SHOP_COLOURS } from '../workers/building_looks';
const v3 = (c: number[]) => `vec3(${c.map((x) => x.toFixed(3)).join(',')})`;
/**
 * Facade shader for the ordinary buildings. The worker lays out bays per wall (aW); everything here is painted
 * per fragment: recessed windows with reveal and interior mapping, blinds and curtains, sills and lintels,
 * arched heads, grouped windows, pilasters and quoins, shopfronts with transoms and painted sign bands,
 * curtain walls, metal panels, garage doors, siding and brick colour, plinth, cornice and gutters.
 * Coordinates on a wall: u metres along the wall (vU.x), v metres up from 0.5 m below ground (vU.y).
 *
 * aW.z flags: bits 0-2 class (0 frame house, 1 apartments, 2 brick block, 3 hall, 4 lab, 5 flat office, 6 tower, 7 outbuilding),
 * 8 front wall, 16 shopfront, 32 garage, 64 balconies, 128 porch, 256 dormer face, 512*n per-wall variant n (0-15), 8192*use (shop unit: 1 retail, 2 food, 3 bank, 4 bar, 5 service), 131072 older brick row, 262144*w window type and 2097152*t trim from a source (building_looks.ts; 0 = by seed).
 * Wall styles: 0 red brick, 1 dark brick, 2 limestone, 3 lap siding, 4 precast concrete panels (procedural), 5 glass, 6 stucco, 7 painted block (procedural).
 */
export const VERT_DECL = 'attribute vec4 aI;attribute vec4 aW;varying vec2 vU;varying vec3 vWp,vWn;flat varying vec4 vI;flat varying vec4 vW;';
export const VERT_BODY = 'vU=uv;vI=aI;vW=aW;vWp=(modelMatrix*vec4(position,1.)).xyz;vWn=normal;';
/** Near-only detail (kind >= 10) collapses beyond its building's radius + 70 m; all vertices of a building agree because they use its centre. */
export const VERT_AFTER = `if(aI.w>9.5){vec2 bc=(modelMatrix*vec4(aW.x,0.,aW.y,1.)).xz;if(length(bc-cameraPosition.xz)>aW.z+70.)gl_Position=vec4(0.,0.,2.,1.);}`;

export const FRAG_DECL = `precision highp sampler2DArray;uniform sampler2DArray tC,tN,tA;uniform sampler2D tS,tF;uniform float uNight,uWetB;varying vec2 vU;varying vec3 vWp,vWn;flat varying vec4 vI;flat varying vec4 vW;${NOISE}
#define G0 .5
const vec3 SHOPC[${SHOP_COLOURS.length}]=vec3[${SHOP_COLOURS.length}](${SHOP_COLOURS.map(v3).join(',')});
vec3 bN=vec3(0,0,1);float bR=.9,bM=0.,bAO=1.,bL=1.;vec3 bE=vec3(0);
float sat(float x){return clamp(x,0.,1.);}
float sdb(vec2 p,vec2 h){vec2 d=abs(p)-h;return max(d.x,d.y);}
float bitf(float b,float k){return mod(floor(b/exp2(k)),2.);}
vec3 skyc(vec3 d){return mix(vec3(.62,.7,.8),vec3(.3,.5,.85),pow(sat(d.y),.55));}
/** Window opening; arched heads when ar > .5. */
float winSd(vec2 p,vec2 s,float ar){float d=sdb(p,s*.5);if(ar>.5){float r=s.x*.5;float db=sdb(p-vec2(0.,-r*.5),vec2(r,(s.y*.5-r*.5)));float dc=length(p-vec2(0.,s.y*.5-r))-r;d=min(db,dc);}return d;}
/** Room behind a window. hit = point on the glass (m from window centre), rd = ray in wall frame (u,v,depth into the room). */
vec3 roomCol(vec2 hit,vec3 rd,vec2 ws,float fl,float ceil_,float hw,float rnd,out float lum){
 float D=2.2+2.*fract(rnd*5.7),t=1e3;vec3 col=vec3(.2);rd.z=max(rd.z,.05);
 float tb=D/rd.z;float tf=rd.y<-1e-3?(fl-hit.y)/rd.y:1e3,tc=rd.y>1e-3?(ceil_-hit.y)/rd.y:1e3;float ts=rd.x>1e-3?(hw-hit.x)/rd.x:rd.x<-1e-3?(-hw-hit.x)/rd.x:1e3;
 t=min(min(tb,tf),min(tc,ts));vec3 p=vec3(hit,0.)+rd*t;float hue=fract(rnd*7.31);
 vec3 wall=mix(mix(vec3(.55,.5,.4),vec3(.42,.5,.55),step(.33,hue)),vec3(.5,.42,.4),step(.66,hue));
 if(t==tf)col=vec3(.2,.13,.08)*(.6+.8*vn(p.xz*vec2(2.,9.)));else if(t==tc)col=vec3(.75);else if(t==ts)col=wall*.85;
 else{col=wall;float px=fract(rnd*11.3)-.5;if(abs(p.x-px*hw)<.35&&abs(p.y-(ceil_*.55+fl*.45))<.28)col=vec3(.15,.25,.3)+.3*wall; // picture
  if(p.y<fl+.9+.5*fract(rnd*3.3)&&abs(p.x+px*hw)<hw*.55)col=mix(col,vec3(.12,.09,.07),.8);} // furniture
 lum=1.-.55*sat(t*rd.z/D);return col*lum;}
/** Ray against an axis-aligned box; returns the entry distance or 1e3. */
float bxHit(vec3 ro,vec3 rd,vec3 lo,vec3 hi){vec3 inv=1./rd;vec3 t0=(lo-ro)*inv,t1=(hi-ro)*inv;vec3 tm=min(t0,t1),tM=max(t0,t1);float tn=max(max(tm.x,tm.y),tm.z),tf=min(min(tM.x,tM.y),tM.z);return(tn>tf||tf<0.||tn<0.)?1e3:tn;}
/** Inside of a shop seen through its glass. Four simple layouts chosen by the mapped use: 1 retail shelves and a display table, 2 food tables with pendant lamps and a counter with a menu board,
 * 4 bar or take-out: a long counter with a lit menu and bottle shelf, 3 and 5 a desk and a lit wall panel. hit = point on the glass (m from the glass centre), fl and ce = floor and ceiling height in the same frame. */
vec3 shopRoom(vec2 hit,vec3 rd,float hw,float fl,float ce,int use,float rnd,out float lum){
 rd.z=max(rd.z,.05);float D=4.5+4.*fract(rnd*5.7);vec3 ro=vec3(hit,0.);
 float tb=D/rd.z,tf=rd.y<-1e-3?(fl-hit.y)/rd.y:1e3,tc=rd.y>1e-3?(ce-hit.y)/rd.y:1e3,ts=rd.x>1e-3?(hw-hit.x)/rd.x:rd.x<-1e-3?(-hw-hit.x)/rd.x:1e3;
 float t=min(min(tb,tf),min(tc,ts));vec3 p=ro+rd*t;float hue=fract(rnd*7.31),k2=fract(rnd*3.77),k3=fract(rnd*9.13),k4=fract(rnd*13.9);
 vec3 wall=hue<.2?vec3(.5,.48,.44):hue<.36?vec3(.23,.24,.25):hue<.5?vec3(.13,.17,.15):hue<.64?vec3(.42,.37,.29):hue<.78?vec3(.27,.14,.1):hue<.9?vec3(.55,.55,.53):vec3(.16,.19,.25);
 vec3 wood=k2<.3?vec3(.16,.09,.05):k2<.55?vec3(.3,.2,.12):k2<.8?vec3(.09,.075,.065):vec3(.4,.37,.33);
 vec3 flo=k3<.4?vec3(.2,.13,.08):k3<.7?vec3(.24,.23,.22):vec3(.11,.1,.095);vec3 top=k4<.45?vec3(.5,.49,.46):k4<.75?vec3(.06):vec3(.3,.29,.27);
 vec3 col=wall;
 if(t==tf)col=flo*(k3<.4?.7+.5*vn(p.xz*vec2(2.,9.)):.92+.08*step(.03,min(fract(p.x/.6),fract(p.z/.6))));
 else if(t==tc){col=top;vec2 q=fract(p.xz/vec2(1.8,1.6));col+=vec3(1.,.9,.72)*.8*step(length((q-.5)*vec2(1.8,1.6)),.13);} // recessed lamps
 else if(t==tb){float y=p.y-fl;
  if(use==1&&y>.2&&y<2.2){float sh=floor((y-.2)/.42),in1=fract((y-.2)/.42),bx=floor(p.x*5.+sh*3.);float it=h21(vec2(bx,sh+rnd*50.));vec3 gd=mix(vec3(dot(vec3(it,fract(it*7.),fract(it*13.)),vec3(.33))),vec3(it,fract(it*7.),fract(it*13.)),.45)*.45;col=in1>.9?wood:in1<.35+.5*fract(it*5.)?gd:wall*.45;}
  else if((use==2||use==4)&&y>1.55&&y<2.25&&abs(p.x)<hw*.45){float fx=abs(fract(p.x/.9)-.5);float mk=step(.55,fract(y*8.))*step(.12,fx)*step(fx,.42)*step(.35,h21(vec2(floor(y*8.),floor(p.x/.9))));float mf=smoothstep(.02,.07,fwidth(p.y));vec3 bk=mix(vec3(.1,.095,.09),wall*.5,.35);col=fx>.47?wall*.7:mix(bk,vec3(.55,.52,.44),mix(mk,.3,mf));} // menu boards; from afar the lines blend into a mid tone instead of a black rectangle
  else if(use==4&&y>1.05&&y<1.5){float bt=h21(vec2(floor(p.x*11.),rnd));col=mix(vec3(.05,.035,.025),bt<.4?vec3(.4,.24,.07):bt<.7?vec3(.08,.2,.1):vec3(.35,.33,.3),step(.3,fract(p.x*11.))*step(y,1.4));}
  else if(y<1.1)col=wall*.62;
  float dx=abs(p.x-(k2-.5)*hw*1.5);if(use!=1&&dx<.56&&y<2.16){vec3 lf=mix(wall,wood*1.6,.45);col=dx>.47||y>2.07?wall*1.12+.05:lf*(.94+.1*step(.34,dx));if(dx<.14&&y>1.35&&y<1.85)col=wall*.6+.12;}} // door to the back room: a leaf near the colour of the wall, with a frame and a small window, not a black hole
 else{float y=p.y-fl;col=wall*.85;if(use==1&&y<1.9&&y>.15){float it=h21(vec2(floor(p.z*4.),floor(y/.42)+rnd*30.));col=mix(wall*.4,vec3(it,fract(it*7.),fract(it*13.))*.35+.05,step(fract(y/.42),.7));}
  else if(y>1.2&&y<1.9&&fract(p.z/1.7)<.45)col=mix(wall,vec3(.12,.11,.1),.8);} // pictures on the side wall
 float tt;vec3 lo,hi;
 // counter across part of the back, on the left or on the right
 if(use!=1||k4>.5){float cx=(k2<.5?-1.:1.)*hw*.35;lo=vec3(cx-hw*.55,fl,D-1.5);hi=vec3(cx+hw*.55,fl+1.05,D-.9);tt=bxHit(ro,rd,lo,hi);if(tt<t){t=tt;float y=ro.y+rd.y*tt;col=y>fl+1.?vec3(.38,.36,.33):wood*(.8+.3*step(.06,fract((ro.x+rd.x*tt)*1.3)));}}
 // tables or display stands: the cell a ray crosses decides whether something stands there and how big it is
 if(use==1||use==2||use==4){for(int q=0;q<3;q++){float zc=1.3+float(q)*1.45;if(zc>D-2.)break;float zt=zc/rd.z;if(zt-.6/rd.z>t)break;if(ro.y+rd.y*zt-abs(rd.y/rd.z)*.5>fl+1.4)continue;float xx=ro.x+rd.x*zt,cw=use==1?2.1:1.5,ci=floor(xx/cw+k3),rr=h21(vec2(ci+17.,float(q)+rnd*60.));if(rr<.35)continue;
   float xc=(ci+.5-k3)*cw+(rr-.65)*.5,hs=use==1?.55:.36,ht=use==1?.85+.5*fract(rr*9.):use==4?1.02:.75;if(abs(xc)>hw-.5)continue;
   lo=vec3(xc-hs,fl+(use==1?0.:ht-.05),zc-hs*.8);hi=vec3(xc+hs,fl+ht,zc+hs*.8);tt=bxHit(ro,rd,lo,hi);if(tt<t){t=tt;col=use==1?mix(wood,vec3(fract(rr*5.),fract(rr*11.),fract(rr*17.))*.35+.05,step(fl+ht*.55,ro.y+rd.y*tt)):wood*1.15;}
   if(use!=1){lo=vec3(xc-.04,fl,zc-.04);hi=vec3(xc+.04,fl+ht-.05,zc+.04);tt=bxHit(ro,rd,lo,hi);if(tt<t){t=tt;col=vec3(.04);} // one leg
    for(int e=0;e<2;e++){float sx=xc+(e==0?-1.:1.)*(hs+.28);lo=vec3(sx-.19,fl+.4,zc-.2);hi=vec3(sx+.19,fl+(e==0?.86:.46),zc+.2);tt=bxHit(ro,rd,lo,hi);if(tt<t){t=tt;col=wood*.55;}}}}}
 lum=1.-.55*sat(t*rd.z/D);return col*lum;}
/** Room behind the glass of a front from the table (shop_fronts.ts): shopRoom with more kinds. 5 mirrors and chairs, 6 bright menu screens over a counter, 7 shelves under cold light with a wall of coolers, 8 rails of clothes, 9 empty. */
vec3 frontRoom(vec2 hit,vec3 rd,float hw,float fl,float ce,int use,float rnd,out float lum){
 int lay=use==5||use==3||use==9?3:use==6?2:use==7||use==8?1:use;vec3 c=shopRoom(hit,rd,hw,fl,ce,lay,rnd,lum);
 rd.z=max(rd.z,.05);float D=4.5+4.*fract(rnd*5.7),t=D/rd.z;vec3 p=vec3(hit,0.)+rd*t;float y=p.y-fl;bool back=abs(p.x)<hw&&p.y>fl&&p.y<ce;
 if(use==6&&back&&y>1.75&&y<2.5&&abs(p.x)<hw*.7){float fx=fract(p.x/1.05);float ln=step(.5,fract(y*9.))*step(.12,fx)*step(fx,.6)*step(.3,h21(floor(vec2(p.x/1.05,y*9.))+rnd*9.));c=mix(vec3(.75,.7,.6),vec3(.25,.18,.12),ln);if(fx>.68&&fx<.92)c=vec3(.6,.35,.2)*(.6+.6*h21(floor(vec2(p.x/1.05,y*3.))+rnd));if(fx<.04)c=vec3(.03);lum=1.4;}
 else if(use==7&&back&&y>.15&&y<2.1){float fx=fract(p.x/.8);c=fx<.05?vec3(.1):vec3(h21(floor(vec2(p.x*9.,y*3.2))),h21(floor(vec2(p.x*9.,y*3.2))+3.),h21(floor(vec2(p.x*9.,y*3.2))+7.))*.4+vec3(.25,.29,.33);if(fract(y*3.2)<.12)c=vec3(.5,.55,.6);lum=1.1;}
 else if(use==8&&back&&y>.55&&y<1.95){float h=h21(vec2(floor(p.x*13.),rnd*31.+floor(y/.8)));c=mix(vec3(h*.35),vec3(h,fract(h*7.),fract(h*13.))*.4,.6)*(.7+.3*fract(p.x*13.));if(fract(y/.8)>.9)c=vec3(.4);lum=.8;}
 else if(use==5&&back&&y>.9&&y<2.1){float fx=abs(fract(p.x/1.5)-.5);if(fx<.3){c=vec3(.4,.43,.45)*(.7+.3*y);lum=.9;}}
 if(use==9){lum*=.6;c=vec3(dot(c,vec3(.33)))*.7;}
 return c;}
/** Glass of a front: room, blinds, reflection of the sky and of the houses opposite. Writes colour, roughness and glow. vU = metres in the unit, vW = unit width, room height, kind + 16 * blind type, room seed; vColor = share of the blind, light on, spare seed. */
vec3 frontPane(vec3 N0,vec3 Tu,vec3 vd,vec3 vc,float far,out float ro,out vec3 em){
 float l=vW.x,ce=vW.y,vdd=max(.12,-dot(vd,N0));int f=int(vW.z+.5),use=f&15,bt=f>>4;vec3 rdw=vec3(dot(vd,Tu),vd.y,vdd)/vdd;vec2 hp=vec2(vU.x-l*.5,vU.y-ce*.5);float lum;
 vec3 rm=frontRoom(hp,rdw,l*.5,-ce*.5,ce*.5,use,vW.w,lum);
 vec3 lamp=use==7||use==3?vec3(.86,.94,1.):use==4?vec3(1.,.52,.24):use==6||use==8?vec3(1.,.86,.66):vc.b<.35?vec3(1.,.62,.3):vc.b<.7?vec3(1.,.74,.45):vec3(1.,.8,.56);
 float pw=use==4?.5:use==7||use==6?1.25:use==9?.0:.85;vec3 c=rm*mix(vec3(1.),lamp,.6)*mix(.42+.3*vc.g,.6,uNight);em=rm*lamp*pw*vc.g*uNight*.2*lum*mix(.5,1.2,sat(vU.y/ce))+lamp*vc.g*uNight*pw*.01;
 float by=ce*(1.-vc.r);if(bt>0&&vU.y>by){float k=bt==3?1.:bt==2?.65+.35*smoothstep(.2,.6,fract(vU.y/.05)):vU.y<by+.04?.6:1.;vec3 b=bt==3?vec3(.34,.27,.19)*(.85+.3*vn(vU*vec2(1.3,.8))):vec3(.42,.41,.38);c=b*k*.8;em=lamp*b*vc.g*uNight*.1*(bt==3?.0:1.);}
 vec3 R=reflect(vd,N0);float hz=.34+.12*vn(vec2(R.x*7.,3.));vec3 opp=vec3(.13,.115,.1)*(.7+.6*vn(vec2(R.x/max(abs(R.z),.1)*9.,R.y*14.)));vec3 rf=mix(opp,skyc(R)*.75,smoothstep(hz-.03,hz+.03,R.y))*(1.-uNight*.93);
 float fr=.09+.6*pow(1.-sat(-dot(vd,N0)),3.5);c=mix(c,rf,fr);em*=1.-fr*.6;ro=.07;return c;}
/** Brick tone of a building (linear): eight clay colours seen on ordinary Midwestern brick, tones for the dark brick style, and a mortar tone. */
vec3 brickTone(float k,bool dark){
 if(dark)return k<.25?vec3(.115,.068,.047):k<.5?vec3(.09,.043,.037):k<.75?vec3(.155,.107,.077):vec3(.078,.06,.05);
 return k<.2?vec3(.21,.082,.06):k<.36?vec3(.25,.115,.078):k<.5?vec3(.162,.072,.045):k<.63?vec3(.15,.052,.04):k<.74?vec3(.42,.3,.165):k<.84?vec3(.33,.205,.117):k<.92?vec3(.156,.122,.098):vec3(.29,.13,.086);}
vec3 mortarTone(float k){return k<.35?vec3(.36,.33,.28):k<.6?vec3(.24,.225,.2):k<.8?vec3(.45,.42,.36):k<.92?vec3(.15,.13,.115):vec3(.3,.2,.15);}
/** Foundation, on the wall base and on the part below it where the ground falls away: cast concrete with board and pour marks, or coursed stone. u, v metres (v = 0 at the wall's lower edge). */
vec3 foundation(float u,float v,float sd,float g,bool stone,float far,out float nrm){
 float tone=fract(sd*3.7);nrm=0.;vec3 b;
 if(stone){float row=floor(v/.3);vec2 q=vec2(u/.72+.5*mod(row,2.)+h21(vec2(row,sd*9.))*.4,v/.3),id=floor(q),f=fract(q);vec2 d=min(f,1.-f)*vec2(.72,.3);float j=1.-smoothstep(.004,.014,min(d.x,d.y));
  b=(tone<.5?vec3(.27,.245,.195):vec3(.215,.2,.175))*(.8+.36*h21(id+sd*11.));b*=1.-.5*j*(1.-far);nrm=j;}
 else{b=tone<.4?vec3(.185,.177,.162):tone<.75?vec3(.145,.138,.127):vec3(.205,.186,.158);float pour=1.-smoothstep(.0,.02,abs(fract(v/.62+.13)-.5)*.62);b*=1.-.18*pour*(1.-far);}
 return b*(.72+.5*vn(vec2(u*.8,v*1.7)+sd*40.))*(.86+.28*vn(vec2(u*9.,v*7.)))*mix(1.,.8+.5*g,.5);}
/** Warm window light, colour temperature varies per room; a few rooms glow blue from a screen. */
vec3 roomLamp(float k){return k<.06?vec3(.45,.62,1.):k<.35?vec3(1.,.42,.14):k<.7?vec3(1.,.58,.24):k<.92?vec3(1.,.7,.38):vec3(.95,.85,.65);}`;

/** Replaces #include <color_fragment>: writes diffuseColor, bN, bR, bAO, bE. */
export const FRAG_COLOR = `
vec3 N0=normalize(vWn);int kind=int(vI.w+.5);if(kind>=10)kind-=10;int st=int(vI.x+.5);float sd=vI.y,H=vI.z;
vec3 Tu=normalize(vec3(-N0.z,0.,N0.x));vec3 vd=normalize(vWp-cameraPosition);
float aw0=(fwidth(vU.x)+fwidth(vU.y))*.7+1e-4;float pf=aw0/.7*.5; // metres per pixel on this surface
float farK=smoothstep(.16,.5,pf);
bool wallk=kind==0||kind==2;
float ly=kind==1?7.:kind==3?6.:wallk?(st==0?0.:st==1?1.:st==2?2.:st==3?3.:st<=5?4.:5.):4.;
float rep=wallk?(st==0?2.15:st==1?1.5:st==3?2.4:3.):kind==3?2.2:4.; // brick: red brick texture has 39 courses and dark brick 22 per repeat; 2.15 m and 1.5 m give 55 and 68 mm per course (real 67 mm = 57 mm brick + 10 mm joint)
vec2 uvT=kind==1?vWp.xz/4.:(wallk?vec2(vU.x+sd*17.,vU.y):vU)/rep;
if(kind==7)uvT=(abs(N0.y)>.5?vWp.xz:vU)/2.;
vec2 gx=dFdx(uvT),gy=dFdy(uvT); // derivatives before the per-row shift, so mip selection ignores the jump
if(wallk)uvT.x+=h21(vec2(floor(uvT.y),sd*31.))*1.7; // stagger each texture row so tile seams do not line up
vec3 tc=textureGrad(tC,vec3(uvT,ly),gx,gy).rgb;vec3 tn=textureGrad(tN,vec3(uvT,ly),gx,gy).xyz*2.-1.;vec3 ta=textureGrad(tA,vec3(uvT,ly),gx,gy).rgb;
bN=tn;bR=clamp(ta.g,.4,1.);bAO=ta.r;float g=dot(tc,vec3(.3,.59,.11));
if(wallk&&(st==2||st==5||st==6)){float g2=dot(textureGrad(tC,vec3(uvT*.613+vec2(.37,.11),ly),gx*.613,gy*.613).rgb,vec3(.3,.59,.11));g=mix(g,g2,.5)*(.9+.2*vn(vWp.xz*.13+vWp.y*.11));} // a second, incommensurate sample hides the 3 m repeat
vec3 c=tc;
if(kind==1){c=mix(vec3(dot(vColor.rgb,vec3(.33))),vColor.rgb,.45)*1.7*mix(1.,g/.35,.55)*.95*(.85+.3*fbm(vWp.xz*.2));}
else if(kind==3){c=vColor.rgb*mix(1.,g/.22,.5)*.95*(.85+.3*fbm(vWp.xz*.2));bR=.92;}
else if(kind==4&&vI.x>199.){ // parts of the fronts from the table
 bN=vec3(0,0,1);bAO=1.;bR=.5;int s4=int(vI.x+.5);
 if(s4==200){vec3 em;c=frontPane(N0,Tu,vd,vColor.rgb,farK,bR,em);bE+=em;bL=.15;}
 else if(s4==202){vec2 q=vU;float fm=max(step(q.x,.05)+step(vW.x-.05,q.x),step(q.y,.12)+step(vW.y-.06,q.y));c=mix(vec3(.045,.05,.052)+skyc(reflect(vd,N0))*.12*(1.-uNight*.9),vColor.rgb,min(fm,1.));bE+=(1.-min(fm,1.))*uNight*vec3(1.,.7,.42)*.006;bR=.15;bL=.3;}
 else if(s4==204){vec2 q=vec2(fract(vU.x*.9999),vU.y);float h=vColor.r,h2=vColor.g;vec3 a=mix(vec3(h,fract(h*5.3),fract(h*9.7)),vec3(.5),.45)*.55,b=h2<.5?vec3(.72,.69,.62):vec3(.06,.06,.08);c=q.y>.42+.3*h2?a*(.8+.4*step(length((q-vec2(.5,.75))*vec2(1.,1.3)),.17)):b;if(q.y<.38&&q.y>.08&&fract(q.y*13.)<.45&&q.x>.1&&q.x<.1+.75*h21(vec2(floor(q.y*13.),h*40.)))c=h2<.5?vec3(.12):vec3(.6);c*=.9;bL=.5;bR=.6;}
 else if(s4==205){vec2 q=vU;float r5=floor(q.y*14.);c=vec3(.035,.036,.038);if(fract(q.y*14.)<.45&&q.y<.86&&((q.x>.08&&q.x<.12+.45*h21(vec2(r5,sd*31.)))||(q.x>.8&&q.x<.92)))c=vec3(.6,.57,.5);if(q.y>.9&&q.x>.3&&q.x<.7)c=vec3(.6,.45,.2);bE+=c*uNight*.05;}
 else{c=vColor.rgb;bE+=vColor.rgb*uNight*.17;bR=.4;}}
else if(kind==4&&vI.x>159.&&vI.x<161.){vec2 q=vU;float bd=floor(q.y/.14),gr=vn(vec2(q.x*2.3+bd*7.,q.y*42.))*.5+vn(vec2(q.x*9.,q.y*90.+bd))*.5;c=vColor.rgb*(.7+.35*h21(vec2(bd,floor(q.x/2.4+h21(vec2(bd,2.))))))*(.72+.5*gr);c*=1.-.5*(1.-farK)*step(fract(q.y/.14),.05);bN=vec3(0,0,1);bR=.7;bAO=1.;}
else if(kind==8&&vI.x>.5){ // lettering of the fronts: vI.z = sheet units per metre; mode 2 letters stand 5 cm in front of the band, a few steps along the view ray find their sides
 vec2 q=vU;float a=texture(tF,q).r,w8=max(fwidth(a),.08);bN=vec3(0,0,1);bAO=1.;bR=.45;c=vColor.rgb;float cov=smoothstep(.5-w8,.5+w8,a);
 if(vI.x>1.5){vec2 pr=vec2(-dot(vd,Tu),vd.y)/max(.2,-dot(vd,N0))*vI.z*vec2(.5,1.)*.05;float sd8=0.;for(int k=1;k<5;k++)sd8=max(sd8,texture(tF,q+pr*float(k)*.25).r);sd8=smoothstep(.4,.6,sd8);if(max(cov,sd8)<.5)discard;c=mix(c*.32,c,cov);bE+=vColor.rgb*uNight*.3*cov;}
 else{if(cov<.5)discard;bE+=vColor.rgb*uNight*.12;}}
else if(kind==4){c=vColor.rgb;if(vI.x>99.&&vI.x<149.)c*=mix(1.,.5,step(.5,fract(vU.x/.3)))*(.9+.2*fbm(vU*4.));if(vI.x>149.)bE+=vec3(1.,.6,.26)*uNight*.55*step(.3,fract(sd*13.));bN=vec3(0,0,1);bR=.55;bAO=1.;}
else if(kind==8){float sl=vW.w;vec2 uvS=vec2((mod(sl,4.)+vU.x)/4.,1.-(floor(sl/4.)+1.-vU.y)/42.);float sg=texture(tS,uvS).r;if(sg<.45)discard;c=vColor.rgb;bN=vec3(0,0,1);bR=.5;bAO=1.;bE+=vColor.rgb*uNight*.22*step(.3,fract(sd*13.));}
else if(kind==5){c=vColor.rgb*(.8+.4*fbm(vU*3.));bN=vec3(0,0,1);bR=.45;bAO=1.;float rib=step(.5,fract(vU.x*5.));c*=.85+.15*rib;}
else if(kind==7){c=g*vec3(1.1)*vColor.rgb*1.4;bN*=vec3(.5,.5,1.);}
else if(kind==9){float nn;c=foundation(vU.x,vU.y,sd,g,(int(vW.z+.5)&7)==3,farK,nn);bN=vec3(0,-.3*nn,1.);bR=.93;bAO=1.-.3*nn;}
else if(kind==6){bN=vec3(0,0,1);c=vColor.rgb;bAO=1.;float bar=step(.22,fract(vU.x/.13)),rail=step(.93,vU.y)+step(vU.y,.07);if(bar*(1.-rail)>.5)discard;}
else{
 // ---------- masonry / siding facade
 float per=floor(vW.y/256.),L=vW.x,nb=vW.y-per*256.;int fl=int(vW.z+.5);int cls=fl&7;bool front=(fl&8)!=0,shop=(fl&16)!=0,gar=(fl&32)!=0,balc=(fl&64)!=0,porch=(fl&128)!=0,dorm=(fl&256)!=0;
 float wv=float((fl/512)&15);int us=(fl/8192)&7;bool old=(fl&131072)!=0;float wr=h21(vec2(wv*3.7+1.,sd*53.));
 float floors=max(1.,floor(vW.w/64.));float doorBay=mod(vW.w,64.)-1.;
 bool tower=cls==6;bool glassT=tower&&st==5;bool panelT=tower&&(st==4||st==6);
 if(tower&&!glassT&&!panelT)cls=1; // brick tower: punched windows with glass strips
 int av=0;if(cls==1){if(st==4||st==6||panelT)av=1+int(fract(sd*3.3)*2.);else if(st<=1)av=int(fract(sd*7.31)*2.);}
 bool src=vColor.r<.995||vColor.g<.995||vColor.b<.995; // a colour from a source (building_looks.ts, building:colour)
 vec3 bkT=vec3(0),mrT=vec3(0);
 if(st<=1){ // one clay tone and one mortar tone per building from its seed; each brick keeps its own light and dark from the texture
  bkT=src?mix(vec3(dot(vColor.rgb,vec3(.3,.59,.11))),vColor.rgb,.6)*.82:brickTone(fract(sd*7.7),st==1)*(.86+.3*fract(sd*13.3));if(cls==3&&!src)bkT=mix(bkT,vec3(.2,.075,.05),.55);
  mrT=mortarTone(fract(sd*9.1))*(st==1?.7:1.);
  float mm=st==0?smoothstep(.62,.36,(tc.r-tc.b)/max(tc.r,.02)):smoothstep(.075,.15,g);mm=mix(mm,.17,farK);
  float bv=pow(clamp(g/(st==0?.19:.035),.25,2.2),.6);
  c=mix(bkT*mix(bv,1.,farK*.6)*(.94+.12*vn(vU*vec2(.7,.4)+sd*20.)),mrT*.8,mm);}
 if(st==2){ // cut stone: courses .34 m high, blocks .78 m long in running bond, a tone per block, shadowed joints that fade before they are thinner than a pixel
  vec2 aq=vec2(vU.x/.78+.5*mod(floor(vU.y/.34),2.)+sd*7.,vU.y/.34);vec2 aid=floor(aq),af=fract(aq);vec2 ad=min(af,1.-af)*vec2(.78,.34);float aj=(1.-smoothstep(.004-aw0*.3,.011+aw0*.3,min(ad.x,ad.y)))*(1.-farK*.65);
  c=g*vec3(1.55,1.45,1.25)*(.86+.28*h21(aid+sd*13.))*(1.-.38*aj);bAO*=1.-.3*aj;}
 if(st==4){ // precast concrete panels: 1.5-2.4 m wide, 12 mm joints with chamfered edges, a tone and a grain per panel
  float pw=mix(1.5,2.4,fract(sd*5.3)),ph=mix(1.2,1.5,step(.5,fract(sd*7.9)));
  vec2 pp=vec2(vU.x/pw,vU.y/ph);vec2 pid=floor(pp),pf=fract(pp);vec2 dj=min(pf,1.-pf)*vec2(pw,ph);float jt=min(dj.x,dj.y);
  float jm=(1.-smoothstep(.007-aw0*.5,.007+aw0*.5,jt))*(1.-farK*.7),chm=smoothstep(.04,0.,jt)*(1.-smoothstep(.014,.05,aw0)); // the bevel fades before it is thinner than a pixel, else it breaks into bright dashes
  float pr1=h21(pid+sd*31.),pr2=h21(pid*1.7+sd*17.);
  vec3 pb=fract(sd*3.1)<.35?vec3(.64,.63,.6):fract(sd*3.1)<.65?vec3(.68,.64,.56):vec3(.56,.59,.62);
  float gr=vn(vU*70.)*.5+vn(vU*23.)*.5;
  c=pb*(.86+.2*pr1)*(.94+.1*mix(gr,.5,farK))*mix(vec3(1.),vec3(1.03,1.,.96),pr2);
  c*=1.-.06*step(.7,pr1)*vn(vU*3.);c*=1.-.62*jm;bAO=1.-.5*jm;bN=vec3((pf.x<.5?-1.:1.)*.5*chm,(pf.y<.5?-1.:1.)*.5*chm,1.);bR=.82;
  if(src)c=vColor.rgb*c/max(dot(c,vec3(.33)),.2)*.62;}
 if(st==7){ // painted concrete block: 400 x 200 mm units, 10 mm joints, running bond
  vec2 bq=vec2(vU.x/.4+.5*mod(floor(vU.y/.2),2.),vU.y/.2);vec2 bid=floor(bq),bf=fract(bq);vec2 dj=min(bf,1.-bf)*vec2(.4,.2);float jt=min(dj.x,dj.y);
  float jm=(1.-smoothstep(.005-aw0*.5,.005+aw0*.5,jt))*(1.-farK*.8);
  vec3 pc=sd<.25?vec3(.66,.6,.48):sd<.5?vec3(.62,.62,.6):sd<.75?vec3(.72,.7,.64):vec3(.52,.5,.46);
  if(src)pc=vColor.rgb;
  c=pc*(.9+.2*h21(bid+sd*13.))*(.92+.16*g);c*=1.-.5*jm;bN=vec3(0,0,1);bAO=1.-.4*jm;bR=.9;}
 if(st==5)c=vec3(.16,.2,.22);
 // painted siding / stucco: palette per building, vertical lap texture, trim contrasts with the cladding
 vec3 sidC=vec3(.8);
 if(st==3||st==6){vec3 pal=sd<.2?vec3(.62,.6,.55):sd<.34?vec3(.36,.43,.5):sd<.48?vec3(.58,.5,.36):sd<.6?vec3(.4,.46,.36):sd<.72?vec3(.66,.65,.62):sd<.84?vec3(.45,.24,.2):sd<.92?vec3(.26,.32,.4):vec3(.52,.56,.48);
  if(src)pal=vColor.rgb;sidC=pal;c=pal*mix(1.,g*2.2,.35);
  if(st==3){float q=fract(vU.y/.18);c*=.72+.28*smoothstep(0.,.16,q);bN=vec3(0,mix(.35,-.1,q),1.);}bR=.8;}
 if(kind==2){if(st==2||st==5)c*=vColor.rgb;if(vW.y>0.)c*=vW.y;}
 else{
 bool home=cls==0||cls==7;float u=vU.x,v=vU.y;
 // trim: white on dark siding, sometimes dark or coloured on light siding, limestone on masonry
 float tk=fract(sd*6.3);vec3 trimC=tk<.4?vec3(.46,.43,.36):tk<.62?vec3(.33,.32,.3):tk<.76?vec3(.2,.135,.1):tk<.88?vec3(.55,.53,.47):vec3(.1,.1,.1);if(cls==3)trimC=vec3(.48,.45,.375);{int lt=(fl/2097152)&7;if(lt==1)trimC=vec3(.62,.59,.52);else if(lt==2)trimC=vec3(.46,.43,.36);else if(lt==3)trimC=vec3(.07);else if(lt==4)trimC=c*.7;}
 int lty=int(fract(sd*23.7)*4.);if(cls==3)lty=0;if(st>1&&lty>0)lty=3; // lintel: 0 stone, 1 brick soldier course, 2 brick segmental hood, 3 none (steel angle)
 if(home&&st!=0&&st!=1){float tl=dot(sidC,vec3(.33));trimC=tl>.55?(fract(sd*7.7)<.4?vec3(.22,.24,.26):fract(sd*7.7)<.6?vec3(.3,.38,.3):vec3(.9,.9,.88)):vec3(.88,.87,.84);}
 if(st==0&&home)trimC=fract(sd*5.3)<.3?vec3(.3,.34,.3):vec3(.8,.79,.76);
 if(st==1&&home)trimC=vec3(.84,.82,.78);
 float fh=(H-G0-(home?.25:(tower?.5:.9)))/floors;float r=floor((v-G0)/fh),fv=v-G0-r*fh;
 if(dorm){fh=H-G0-.25;r=0.;fv=v-G0;floors=1.;}
 float fnd=dorm?-1.:home?G0+.4:(cls==3?G0+.9:G0+.35);
 if(v<fnd){float nn;vec3 cc=foundation(u,v,sd,g,cls==3,farK,nn);c=mix(c,cc,smoothstep(fnd+.012,fnd-.012,v));bN=vec3(0,-.3*nn,1);}
 // corner boards and downspouts on frame houses
 if(st==3&&home){float cb=min(u,L-u);c=mix(c,trimC,step(cb,.11)*.95);c=mix(c,vec3(.8,.8,.78),step(.13,u)*step(u,.2)*step(v,H)*step(G0,v)*.9*(1.-float(dorm)));}
 if(home&&v>H-.14&&v<H){c=mix(c,vec3(.7),.9);bN=vec3(0,.2,1.);}
 // downspouts on masonry blocks, one at each end of a long wall on about half the buildings
 if(!home&&cls!=4&&cls!=7&&!shop&&!dorm&&L>7.&&fract(sd*3.7)<.5){float dsd=min(abs(u-.4),abs(u-(L-.4)));c=mix(c,vec3(.3,.31,.32)*(1.-.25*step(fract(v/1.6),.05)),step(dsd,.05)*step(G0+.15,v)*step(v,H-.35)*.92);}
 // masonry blocks: cornice, string courses, pilasters, quoins
 bool mas=cls==2||cls==3||(cls==1&&st<=2);
 if((cls==2||cls==3)&&v>H-.65&&v<H){float bnd=smoothstep(H-.65,H-.5,v);c=mix(c,st<=1&&fract(sd*4.9)<.5?bkT*(.75+.35*step(.5,fract(v/.13))):trimC,bnd);}
 if(cls==3&&r>=1.&&fv<.16&&r<floors)c=mix(c,trimC,.9);
 if(cls==2&&r>=1.&&fv<.12&&r<floors&&fract(sd*2.9)<.45)c=mix(c,trimC,.8);
 if(cls==2&&r>=floors-1.&&fv>fh-.24&&fv<fh-.04&&r<floors)c=mix(c,c*(.62+.6*step(.5,fract(u/.26))),1.-farK); // frieze under the cornice
 if(cls==3&&st<=1){ // limestone base course and quoined corners
  float cb=min(u,L-u);float qb=step(cb,.55)*step(.5,fract(floor((v+.2)/.42)*.5+.25*step(cb,.3)));if(fract(sd*8.7)<.4)c=mix(c,trimC,qb*.9);}
 if(panelT){float pj=step(fract(u/1.5),.02)+step(fract((v-G0)/.75),.02);vec3 pc=sd<.3?vec3(.62,.64,.66):sd<.6?vec3(.22,.24,.27):vec3(.5,.45,.38);c=pc*(.92+.08*vn(vec2(floor(u/1.5),floor((v-G0)/.75))))*(1.-.3*min(pj,1.));bR=.4;}
 if(!glassT&&nb>.5&&r>=0.&&r<floors&&(v<H-.35||dorm)){
  if(shop&&r<.5&&fh>2.2){nb=max(1.,floor(L/(3.2+1.2*fract(wr*5.))+.5));doorBay=floor(nb*(.15+.7*fract(wr*9.)));} // the shop floor has its own, wider bays
  float bw=L/nb,bi=min(nb-1.,floor(u/bw)),fu=u-bi*bw-bw*.5;
  float rnd=h21(vec2(bi*7.13+sd*91.+wv*13.,r*3.7+L));
  float wsx=.9+.22*fract(sd*13.1)+.12*(wr-.5),wsy=.92+.16*fract(sd*17.3);
  vec2 ws=vec2(.95,1.45)*vec2(wsx,wsy);float sill=.8,dg=.1,arch=0.;
  bool pil=false;float ground=step(r,.5);
  if(cls==0&&!dorm){ws=vec2(.82+.2*fract(sd*5.7)+.1*wr,1.38+.2*fract(sd*3.3));sill=.78;}
  if(dorm){ws=vec2(1.05,fh-.95);sill=.5;}
  int wt=(fl/262144)&7;float wk2=fract(sd*8.1);
  if(cls==1){ws=vec2(1.15,1.6)*vec2(wsx,wsy);sill=.88;dg=.14;             // double-hung sash
   if(av==0&&wk2>.55)ws.x=1.75;                                          // a pair of sashes
   if(av==1){ws=vec2(mod(bi,3.)>1.5?1.05:1.75,min(1.75,fh-1.2));sill=.75;}  // newer blocks: tall casements, one narrow bay in three
   if(av==2){ws=vec2(mod(bi+floor(sd*7.),2.)<.5?1.8:1.2,1.45);sill=.95;}
   if(ground>.5){ws.y=min(fh-1.,ws.y+.25);sill=.7;}}
  else if(cls==2){ws=vec2(1.02,1.85)*vec2(wsx,wsy);sill=.68;dg=.2;pil=true;
   if(bw>3.1&&wk2<.5)ws.x=1.9;                                            // grouped pair
   if(r>=1.&&ground<.5&&fract(sd*3.7)<.22)arch=1.;
   if(r>=floors-1.&&floors>2.)ws.y*=.86;
   if(old){ws=vec2(clamp(bw*.37,.84,1.04),1.72+.2*fract(sd*9.));sill=.7;dg=.14;if(ground>.5&&!shop)ws.y=1.9;}}   // older brick rows: narrow double-hung sashes
  else if(cls==3){ws=vec2(1.2,2.2)*vec2(wsx,wsy);sill=.85;dg=.26;pil=true;
   if(ground>.5){ws=vec2(1.3,fh-1.5);sill=.9;arch=1.;}
   if(floors>=3.&&r>=floors-1.){ws.y*=.8;}
   if(bw>3.6&&ground<.5)ws.x=min(bw-1.5,1.9);}
  else if(cls==4){ws=vec2(bw-.1,fh-.95);sill=.95;dg=.04;}
  else if(cls==5){dg=.1;sill=.92;if(wk2<.35)ws=vec2(bw+.02,1.35+.3*fract(sd*3.1));else if(wk2<.7)ws=vec2(1.35,1.6);else ws=vec2(2.3,1.45);} // ribbon, punched or triple
  if(wt==1){ws=vec2(bw+.02,1.55);sill=.92;dg=.08;arch=0.;}else if(wt==2||wt==5){ws=vec2(clamp(.98+(fh-3.6)*.28,.95,1.7),clamp(fh*.53,1.7,3.6));sill=fh*.19;dg=.16;arch=wt==5?1.:0.;}else if(wt==3){ws=vec2(1.85,clamp(fh*.47,1.6,2.6));sill=fh*.22;arch=0.;}else if(wt==4){ws=vec2(bw-.35,fh-1.);sill=.6;dg=.08;arch=0.;}
  if(panelT&&wt==0){if(wk2<.5){ws=vec2(1.8,1.75);sill=.75;dg=.08;}else{ws=vec2(bw-.3,fh-1.3);sill=.85;dg=.04;}}
  bool rib=ws.x>bw;
  float ph=doorBay>=0.?mod(doorBay,max(per,1.)):floor(per*.5);bool door=r<.5&&!dorm&&(per>.5?abs(mod(bi-ph+per*.5,per)-per*.5)<.5:abs(bi-doorBay)<.5),stairB=per>.5&&r>=.5&&abs(mod(bi-ph+per*.5,per)-per*.5)<.5,patio=balc&&r>=1.&&mod(bi,2.)>.5;
  if(patio){ws=vec2(1.6,2.1);sill=.06;}
  if(cls==4&&st==5)sill=.9;
  ws.x=rib?bw+.02:min(ws.x,bw-.45);ws.y=min(ws.y,fh-sill-.3);
  if(cls==4&&wt==0)ws.x=bw-.12;
  if(stairB&&wt==0&&!panelT){ws=vec2(min(1.15,bw-.7),fh-.8);sill=.4;dg=.18;arch=0.;}
  vec2 wp=vec2(fu,fv-(sill+ws.y*.5));
  float vdd=max(.12,-dot(vd,N0));vec2 pr=vec2(dot(vd,Tu),vd.y)/vdd;
  float aw=aw0;
  bool skipWin=(home&&!front&&rnd<.12&&r>.5&&!dorm)||wt==6;
  vec3 Cw=c;
  // vertical accent strips on apartments (metal panel, glass or dark brick bays)
  if(cls==1&&av>=1&&wt==0){float acc=mod(bi,3.)>1.5?1.:0.;vec3 ac=fract(sd*11.7)<.35?vec3(.1,.11,.12):fract(sd*11.7)<.7?vec3(.35,.28,.2):vec3(.45,.5,.52);
   if(acc>.5){c=ac*(.9+.2*step(.04,fract(v/.9)))*(.92+.08*step(.04,fract(fu/.6+.5)));bR=.45;bN=vec3(0,0,1);Cw=c;}}
  // brick towers: every fourth bay is a glass strip with spandrels
  if(tower&&!panelT&&!glassT&&wt==0&&mod(bi,4.)>2.5){ws=vec2(bw-.9,fh-1.0);sill=.7;}
  // pilasters between bays on masonry blocks
  if(pil&&nb>2.&&fract(sd*12.7)<.45){float pe=abs(fu)-(bw*.5-.17);if(pe>0.&&(cls==2||mod(bi+(fu>0.?1.:0.),2.)<.5)){float ed=smoothstep(.02,.0,abs(pe-.0));if(fract(sd*4.1)<.3)c=mix(c,mix(c,trimC,.6),.8*step(G0+.9,v));else c*=1.-.3*ed*(1.-farK);}}
  // ---------------- entrance door / storefront / garage door
  if(door&&(front||cls==7||per>.5)&&!gar&&!shop){
   vec2 dsz=cls==0?vec2(.95,2.05):vec2(1.7,2.2);vec2 dp=vec2(fu,v-(G0+.12+dsz.y*.5));float dd=sdb(dp,dsz*.5);
   float op=smoothstep(aw,-aw,dd);float cas=smoothstep(aw,-aw,dd-.09);
   if(cls==0){c=mix(c,trimC,cas*.95);
    vec3 dc=sd<.17?vec3(.3,.04,.03):sd<.34?vec3(.03,.06,.16):sd<.5?vec3(.05,.15,.08):sd<.67?vec3(.02,.02,.025):sd<.84?vec3(.28,.14,.06):vec3(.7);
    vec2 pq=abs(dp)-vec2(.31,.38);float pan=step(pq.x,0.)*step(pq.y,0.)*step(.5,abs(dp.y-.1));vec3 dcol=dc*(.8+.2*step(abs(dp.y),.01));
    float gl=step(.55,dp.y)*step(abs(dp.x),.28)*step(sd,.5);dcol=mix(dcol,vec3(.1,.13,.16),gl*.9);dcol=mix(dcol,vec3(.42,.36,.22),step(abs(dp.x-.34),.014)*step(abs(dp.y+.02),.075)*.9);dcol=mix(dcol,vec3(.3,.26,.16),step(length(dp-vec2(.34,-.2)),.022)); // a pull handle and a small lock, no yellow disc
    c=mix(c,dcol*(1.-.25*pan),op);bR=mix(bR,.35,op);bN=mix(bN,vec3(0,0,1),op);bAO=mix(bAO,1.,op);
    float tr=smoothstep(aw,-aw,sdb(dp-vec2(0,dsz.y*.5+.28),vec2(.42,.17)));c=mix(c,vec3(.1,.13,.16),tr);
    bE+=tr*uNight*.2*vec3(1.,.7,.4)*step(.5,fract(sd*21.));
   }else{ // glass double door recessed in the wall: dark reveal on the jambs, frame, transom above
    float rec=smoothstep(aw,-aw,dd-.16);c=mix(c,c*.35,rec*(1.-cas));
    c=mix(c,trimC*.8,cas);float gl=smoothstep(aw,-aw,dd+.06)*smoothstep(-aw,aw,abs(dp.x)-.03);
    vec3 refl=skyc(reflect(vd,N0))*.5;vec3 inside=vec3(.1,.1,.11);c=mix(c,vec3(.04,.04,.045),op);c=mix(c,inside+refl*.6,gl);bR=mix(bR,.08,gl);
    bE+=gl*uNight*vec3(1.,.72,.42)*.09*step(.35,fract(sd*9.))*(.6+.4*vn(dp*3.));}
   Cw=c;skipWin=true;
  }
  if(gar){ // sectional garage door
   vec2 gs=vec2(min(2.6,bw-.4),2.1);vec2 gp=vec2(fu,v-(G0+.05+gs.y*.5));float dd=sdb(gp,gs*.5);float op=smoothstep(aw,-aw,dd);
   float pn=fract((gp.y+gs.y*.5)/.5);vec3 gc=mix(vec3(.82),vec3(.5,.5,.48),step(.4,sd))*(.82+.18*smoothstep(0.,.1,pn));
   float win=step(1.4,gp.y+gs.y*.5)*step(gp.y+gs.y*.5,1.75)*step(abs(gp.x),gs.x*.35);gc=mix(gc,vec3(.08,.1,.12),win);
   c=mix(c,gc,op);bN=mix(bN,vec3(0,mix(.4,-.2,pn),1.),op);bR=mix(bR,.5,op);bAO=mix(bAO,1.,op);skipWin=true;}
  // ---------------- storefront: painted piers, bulkhead with an inset moulding, tall display glass in thin frames, a transom of small panes, a recessed entrance. Sign board, columns and awning are geometry.
  if(shop&&r<.5&&fh>2.2){
   float vv=v-G0,gB=.55,gT=fh-(fh<3.?.8:1.),px=bw*.5-.2;
   vec3 fcol=SHOPC[int(mod(wv,16.))];float fL=dot(fcol,vec3(.3,.59,.11));
   float pier=smoothstep(-aw,aw,abs(fu)-px);
   c=mix(c,fcol*(fL>.3?1.:1.25),pier*step(vv,gT+.4)*.95);
   float bhk=step(vv,gB)*(1.-pier);float inset=sdb(vec2(fu,vv-gB*.5),vec2(px-.12,gB*.5-.07));float mold=smoothstep(aw,-aw,abs(inset)-.012);
   c=mix(c,fcol*(fL>.3?1.:1.25)*(1.+.5*mold),bhk);bR=mix(bR,.5,bhk);bN=mix(bN,vec3(0,0,1),bhk);
   vec2 sp=vec2(fu,vv-(gB+gT)*.5);float dd=sdb(sp,vec2(px,(gT-gB)*.5));float op=smoothstep(aw,-aw,dd),fr=smoothstep(aw,-aw,dd+.045);
   float dwid=min(2.*px-.3,1.7)*.5;float alc=door?smoothstep(aw,-aw,sdb(vec2(fu,vv-(gT+.02)*.5),vec2(dwid,(gT+.02)*.5))):0.;
   float lt=step(.22,fract(sd*17.+bi*.37+wv*.11)); // about three shops in four are open
   vec3 refl=skyc(reflect(vd,N0))*.55*(1.-uNight*.9);
   vec2 shp=sp+pr*.12;float slum;vec3 rmS=shopRoom(vec2(shp.x+u-fu-L*.5,shp.y),vec3(dot(vd,Tu),vd.y,vdd)/vdd,L*.5,-(gB+gT)*.5,fh-.15-(gB+gT)*.5,us,h21(vec2(wv*3.1+7.,sd*40.)),slum);
   float pn=max(1.,floor(2.*px/1.7+.5)),pw2=2.*px/pn;float mull=step(abs(fract((fu+px)/pw2+.5)-.5)*pw2,.022)*step(abs(fu),px-.1)+step(abs(sp.y+(gT-gB)*.5-.12),.02);
   float gy2=sat((sp.y/((gT-gB)*.5)+1.)*.5);float dh=h21(vec2(bi,sd*29.+floor(fu*1.6)));vec3 dcl=dh<.25?vec3(.55,.12,.1):dh<.5?vec3(.15,.25,.5):dh<.75?vec3(.6,.5,.2):vec3(.8,.8,.76);
   float disp=step(.55,dh)*step(vv,1.75)*step(.7,fract(fu*.8+dh*3.)); // goods or menu boards behind the glass
   vec3 inter=rmS;
   vec3 warm=vec3(1.,.86,.62);float cl=smoothstep(.55,1.,gy2)*(.5+.5*step(.5,fract(fu*.6+bi*.31))); // ceiling lamps
   inter=inter*warm*mix(.62,1.05,uNight)+warm*cl*.07; // by day a room is much darker than the street
   vec3 gcol=mix(inter*(.75+.5*lt)*(.75+.25*fbm(vec2(u*1.5,v*2.))),refl*(.55+.6*gy2),.1*(1.-uNight)+.05+.45*pow(1.-sat(-dot(vd,N0)),3.)); // sky reflection only at a slant
   gcol=mix(gcol,fcol*2.,min(1.,mull));
   c=mix(c,fcol*2.,op);c=mix(c,gcol,fr);bR=mix(bR,mix(.5,.08,fr),op);bL=mix(bL,.15,op);bN=mix(bN,vec3(0,0,1),op);bAO=mix(bAO,1.,op);
   vec3 lampc=us==3?vec3(.9,.95,1.):us==4?vec3(1.,.5,.2):roomLamp(.36+.5*h21(vec2(bi,sd*7.)));
   float fx=fract(sp.x*.55+bi*.37+sd),pool=exp(-pow((fx-.5)*3.2,2.)),yy=sat((sp.y/((gT-gB)*.5)+1.)*.5);
   float shelf=1.-.6*step(.62,fract(sp.x*1.7+bi*.3))*step(yy,.55);
   float inten=(.25+.75*yy*yy)*(.62+.38*pool)*shelf*(us==4?.55:1.);
   bE+=op*fr*(1.-alc)*uNight*lt*lampc*.05*(inten+.2*rmS.g)*(1.-min(mull,1.))*(1.-farK*.4);
   // transom: a row of small panes above the glass
   float trH=fh<3.?.0:.3,trm=smoothstep(aw,-aw,sdb(vec2(fu,vv-(gT+.02+trH*.5)),vec2(px,trH*.5)));
   vec3 trc=skyc(reflect(vd,N0))*.4*(1.-uNight*.8)+vec3(.04);trc*=1.-.7*step(abs(fract(fu/.55+.5)-.5)*.55,.02);
   c=mix(c,trc,trm);bE+=trm*uNight*lt*lampc*.05;bR=mix(bR,.1,trm);
   c=mix(c,fcol*2.,smoothstep(aw,-aw,abs(vv-gT-.015)-.02)*step(abs(fu),px)); // rail under the transom
   // recessed entrance: jambs and soffit in shade, the door set back .45 m (parallax), glass door in a thin frame, push bar
   if(alc>.001){
    vec2 hd=vec2(fu,vv)+pr*.45;vec3 dc=c*.3;
    float inD=step(abs(hd.x),dwid)*step(hd.y,gT);
    float stile=step(abs(hd.x),dwid-.07)*step(.12,hd.y)*step(hd.y,gT-.07);
    float gl=stile*step(.3,hd.y)*(1.-step(abs(hd.x),.02))*(1.-step(abs(hd.y-1.),.02)*step(abs(abs(hd.x)-.3),.28));
    vec3 doorc=mix(mix(vec3(.3,.29,.27),fcol*1.6,.6),(vec3(.1,.09,.08)+refl*.5)+vec3(.3,.24,.16)*(.3+.5*lt),gl);
    doorc=mix(doorc,vec3(.5,.5,.52),step(abs(hd.y-1.),.02)*step(abs(abs(hd.x)-.3),.28)*stile);
    dc=mix(dc,doorc,inD);dc=mix(dc,vec3(.5,.49,.46),step(hd.y,.06)*inD);float mat=step(abs(vv-.02),.03)*step(abs(fu),dwid)*(1.-inD);dc=mix(dc,vec3(.12),mat);
    c=mix(c,dc,alc);bE+=alc*inD*gl*uNight*lt*lampc*.04;bR=mix(bR,.35,alc);bN=mix(bN,vec3(0,0,1),alc);
   }
   Cw=c;skipWin=true;}
  // ---------------- window
  if(!skipWin&&!(r<.5&&door)){
   float dOpen=winSd(wp,ws,arch);float op=smoothstep(aw,-aw,dOpen);
   // surround: casing / sill / lintel in the wall plane
   if(st!=5&&!glassT){
    if(home){c=mix(c,trimC,smoothstep(aw,-aw,dOpen-.08)*.97);float sl=smoothstep(aw,-aw,sdb(wp-vec2(0.,-ws.y*.5-.06),vec2(ws.x*.5+.14,.05)));c=mix(c,trimC*1.05,sl);
     // shutters on some frame houses
     if(st==3&&fract(sd*9.3)<.35&&!dorm){vec3 shc=fract(sd*4.3)<.5?vec3(.1,.18,.12):vec3(.08,.1,.18);for(int s=0;s<2;s++){float sx=s==0?-1.:1.;float shs=smoothstep(aw,-aw,sdb(wp-vec2(sx*(ws.x*.5+.3),0.),vec2(.17,ws.y*.5+.04)));c=mix(c,shc*(.8+.2*step(.5,fract(wp.y*9.))),shs);}}}
    else if(cls!=4&&!panelT){
     if(rib){float bd=smoothstep(aw,-aw,abs(abs(wp.y)-ws.y*.5-.05)-.05);c=mix(c,trimC*.9,bd);}
     else{
     float shh=lty==1?.05:.065;vec3 sic=st<=1&&lty==1?bkT*.8*(.75+.4*step(.14,fract(u/.075))):trimC; // sill: stone, or a brick rowlock with the soldier course
     float sl=smoothstep(aw,-aw,sdb(wp-vec2(0.,-ws.y*.5-shh),vec2(ws.x*.5+.08,shh)));c=mix(c,sic,sl);
     if(arch<.5){
      if(lty==0){float lt=smoothstep(aw,-aw,sdb(wp-vec2(0.,ws.y*.5+.1),vec2(ws.x*.5+.1,.1)));c=mix(c,trimC*.95,lt);}
      else if(lty==1&&st<=1){float lt=smoothstep(aw,-aw,sdb(wp-vec2(0.,ws.y*.5+.108),vec2(ws.x*.5+.06,.108)));float jn=step(fract(wp.x/.076+.5),.14)*(1.-farK);c=mix(c,mix(bkT*(.72+.4*h21(vec2(floor(wp.x/.076+.5),bi+r*7.))),mrT*.8,jn),lt);}
      else if(lty==2&&st<=1){float yc=ws.y*.5+.02+.16*(1.-pow(wp.x/(ws.x*.5+.1),2.)),hd=abs(wp.y-yc-.06)-.085;float lt=smoothstep(aw,-aw,max(hd,abs(wp.x)-ws.x*.5-.12));float jn=step(fract(wp.x/.076+.5),.14)*(1.-farK);c=mix(c,mix(bkT*.85,mrT*.8,jn),lt);}
     }else{float ar=smoothstep(aw,-aw,winSd(wp,ws+vec2(.24,.24),1.));vec3 ac=lty==0?trimC:bkT*(.75+.35*step(.14,fract(atan(wp.x,wp.y-ws.y*.5+ws.x*.5)*ws.x/.15)));if(st>1)ac=trimC;c=mix(c,ac,ar*.9*step(-ws.y*.5,wp.y));}}
     if(cls==3&&arch<.5){float ks=smoothstep(aw,-aw,sdb(wp-vec2(0.,ws.y*.5+.25),vec2(.09,.14)));c=mix(c,trimC*1.1,ks);float sr=smoothstep(aw,-aw,sdb(wp,ws*.5+vec2(.14,.14)));c=mix(c,mix(c,trimC,.5),sr*.7);}
     if(cls==1&&av==0){float sr=smoothstep(aw,-aw,sdb(wp,ws*.5+vec2(.06,.06)));if(st>1)c=mix(c,trimC*.9,sr*.5);}
    }
    // grime below the sill and rain streaks from the corners
    c*=1.-.16*step(wp.y,-ws.y*.5)*step(abs(wp.x),ws.x*.5+.1)*smoothstep(-ws.y*.5-.8,-ws.y*.5,wp.y);
   }
   if(op>.001){
    vec3 rdw=vec3(dot(vd,Tu),vd.y,vdd)/vdd; // ray in wall frame, z into the building, per unit depth
    vec2 hit=wp+pr*dg;
    float dH=winSd(hit,ws,arch);
    vec3 col;float rg,em=0.;
    if(dH>0.){ // looking at the side of the opening: the reveal
     col=Cw*.5*(.7+.3*smoothstep(-ws.y*.5,ws.y*.5,hit.y));if(st==5)col=vec3(.05);rg=.9;
    }else{
     float fw=cls==4?.04:.055;float frm=smoothstep(-aw,aw,dH+fw);
     float fq=fract(sd*19.9);vec3 frc=home||(cls==1&&fq<.45)?vec3(mix(.78,.5,farK)):fq<.6?vec3(.045,.042,.04):fq<.75?vec3(.09,.075,.06):fq<.88?vec3(.3,.3,.29):vec3(.05,.07,.06);
     if(cls==4||panelT)frc=vec3(.12,.13,.14);
     if(home&&st==3&&trimC.r<.5)frc=vec3(.2);
     float lum;float fl2=-(sill+ws.y*.5),ce=fl2+fh-.15;
     vec3 rm=roomCol(hit,vec3(rdw.x,rdw.y,rdw.z),ws,fl2,ce,bw*.5,rnd,lum);
     // blinds and curtains
     float ty=fract(rnd*13.7);vec3 cov=vec3(0);float cm=0.;
     float cv=fract(rnd*31.7),bk2=fract(sd*41.3);vec3 lin1=cv<.4?vec3(.6,.58,.53):cv<.7?vec3(.47,.44,.38):cv<.88?vec3(.36,.37,.38):vec3(.3,.24,.2);
     if(cls>=3&&cls!=7){ // schools, labs, offices: one kind of blind in the whole building, pulled to different heights
      if(ty>.4){float lo=ws.y*.5-ws.y*(ty>.93?1.:.12+.62*fract(rnd*3.1));if(hit.y>lo){cov=bk2<.5?vec3(.42,.41,.38):mix(vec3(.5,.49,.46),vec3(.33,.32,.3),step(.45,fract(hit.y/.05)));if(bk2>=.5&&farK>.3)cov=vec3(.42);cm=.92;}}}
     else if(ty<.3){}                                                     // open
     else if(ty<.52){float lo=ws.y*.5-ws.y*(.2+.75*fract(rnd*3.1));if(hit.y>lo){cov=lin1;if(hit.y<lo+.03)cov*=.7;cm=.95;}}          // roller shade
     else if(ty<.68){cov=mix(lin1,lin1*.55,smoothstep(.55,.95,fract(hit.y/.05)));cm=hit.y>ws.y*.5-ws.y*(.4+.6*fract(rnd*7.7))?.9:0.;}   // venetian blind
     else if(ty<.8){float e=(cv<.5?1.:-1.)*hit.x/ws.x+.5;if(e<.35+.65*fract(rnd*5.3)){cov=mix(lin1,lin1*.6,smoothstep(.6,1.,fract(hit.x/.09)));cm=.9;}}  // vertical blind pushed to one side
     else if(ty<.93){float dw=ws.x*(.1+.17*fract(rnd*5.));if(ws.x*.5-abs(hit.x)<dw+.03*sin(hit.y*3.+rnd*9.)){cov=(cv<.25?vec3(.27,.12,.1):cv<.5?vec3(.16,.19,.25):cv<.62?vec3(.17,.21,.15):lin1)*(.8+.2*sin(hit.x*48.+rnd*20.));cm=1.;}}  // curtains, open
     else{cov=lin1*(.82+.18*sin(hit.x*40.+rnd*20.));cm=.8;}                 // sheer, closed
     vec3 refl=skyc(reflect(vd,N0))*(.65+.5*fract(rnd*3.3))*(cls==4||panelT?1.5:1.)*(1.-uNight*.9);
     float fres=cls==4||panelT?.4+.5*pow(1.-sat(-dot(vd,N0)),3.):.2+.55*pow(1.-sat(-dot(vd,N0)),3.);
     col=rm*.5;col=mix(col,cov*.5,cm);col*=mix(.6,1.,smoothstep(0.,.3,-dH))*(1.-.3*smoothstep(.4,0.,ws.y*.5-hit.y))*(.86+.28*fract(rnd*7.7*(1.+farK))); // shade in the reveal, deeper under the head, and each pane its own brightness
     col=mix(col,refl,fres*(1.-.6*cm)+(cls==4||panelT?.1:0.));
     if(cls==4||panelT)col*=vec3(.8,.95,1.);
     // sash bars
     float bars=0.;
     if(cls==0||cls==1||cls==3){bars+=step(abs(hit.y-ws.y*.04),.018);}
     if(cls==3){bars+=step(abs(hit.x),.02)+step(abs(hit.y-ws.y*.3),.014)+step(abs(hit.y+ws.y*.3),.014);}
     if(cls==2&&old)bars+=step(abs(hit.y-ws.y*.04),.022);
     if(cls==4||panelT)bars+=step(abs(fract(hit.x/(bw*.5)+.5)-.5),.02);
     if(cls==5)bars+=step(abs(hit.y-ws.y*.5+.3),.02);
     if(ws.x>1.55&&cls!=4){float pn=max(2.,floor(ws.x/(rib?1.45:.98)+.5)),pw=ws.x/pn;bars+=step(abs(fract((hit.x+ws.x*.5)/pw+.5)-.5)*pw,.032);}
     frm=max(frm,min(1.,bars));
     col=mix(col,frc*(.8+.2*vn(hit*30.)),frm);
     rg=mix(.05,.5,frm);
     // lit rooms at night: about a third, each with its own colour and brightness, curtains cut the light
     float lit=step(home?.67:.64,fract(rnd*57.+sd))*uNight*(1.-frm)*(1.-cm*.5);
     vec3 wc=roomLamp(fract(rnd*91.+.13));
     if(home)wc=mix(wc,vec3(1.,.5,.18),.4);                       // K6: houses warm, tungsten
     else if(cls>=4||panelT)wc=mix(wc,mix(vec3(.78,.9,1.),vec3(1.,.96,.84),fract(rnd*17.)*.6),.72); // offices cool, fluorescent and LED
     float dim=(.4+.95*fract(rnd*23.))*(.8+.4*fract(rnd*5.3+r*.17));
     em=lit*dim*(.5+.7*fbm(hit*1.1+bi))*.17;
     vec3 tintc=cm>.5?mix(wc,cov*2.,.5):wc;
     bE+=op*em*tintc*(rm*1.3+.1)*(1.-.4*cm)*(1.-farK);
     // at distance the lit rooms average into a soft glow instead of a grid of dots
     bE+=op*farK*uNight*.33*.045*vec3(1.,.72,.42)*(.7+.6*vn(vec2(bi*.37,r*.73)+sd*9.));
     col=mix(col,vec3(dot(col,vec3(.33)))*vec3(.8,.9,1.)*.7,farK*.5);
    }
    c=mix(c,col,op);bL=mix(bL,.2,op);bR=mix(bR,rg,op);bN=mix(bN,vec3(0,0,1),op);bAO=mix(bAO,1.,op);
   }
  }
 }
 // ---------------- a wall without windows (outbuildings, blank ends, backs): control joints, a louvre vent, a service door on some, never a plain sheet
 if(!glassT&&nb<.5&&!dorm&&kind==0&&L>3.&&H>2.4){
  float cw=mix(4.2,6.,fract(sd*3.3));float cu2=u/cw;float ci=floor(cu2);float cj=abs(fract(cu2)-.5)*cw;
  float joint=step(cw*.5-.014-aw0*.4,cj)*step(G0+.15,v)*step(v,H-.05)*step(1.5,L)*(1.-farK);c*=1.-.4*joint*(st<=1||st==4||st==7?1.:.4);
  float hv=h21(vec2(ci*3.1+sd*17.,7.3));
  if(hv>.45&&H>3.){vec2 vp=vec2((fract(cu2)-.5)*cw-.9*(hv-.7),v-(G0+(H>4.5?2.5:1.9)));float vs=sdb(vp,vec2(.38,.26));float vo=smoothstep(aw0,-aw0,vs);float sl=step(.45,fract(vp.y*11.));vec3 vc=mix(vec3(.05,.05,.055),vec3(.4,.4,.38),sl*.8);c=mix(c,mix(c*.55,vc,.85),vo);c=mix(c,vec3(.55,.55,.52),smoothstep(aw0,-aw0,abs(vs)-.03)*(1.-vo)*.6);bR=mix(bR,.5,vo);bE+=vo*uNight*.0;}
  else if(hv<.15&&(cls==7||H<5.)&&L>5.){vec2 dp2=vec2((fract(cu2)-.5)*cw,v-(G0+.12+1.05));float ds=sdb(dp2,vec2(.46,1.05));float dop=smoothstep(aw0,-aw0,ds);vec3 dc2=fract(sd*5.1)<.5?vec3(.16,.17,.18):vec3(.24,.09,.06);c=mix(c,trimC*.8,smoothstep(aw0,-aw0,ds-.07));c=mix(c,dc2,dop);bR=mix(bR,.4,dop);}
 }
 // ---------------- curtain wall: tinted glass in a mullion grid, dark spandrels, lit cells at night
 if(glassT&&kind==0&&!dorm){
  float fhT=(H-G0-.5)/floors;float rT=floor((v-G0)/fhT),fvT=v-G0-rT*fhT;
  float nm=max(2.,floor(L/1.5+.5));float mpw=L/nm;float mi=floor(u/mpw),mu=u-mi*mpw;
  vec3 tint=sd<.35?vec3(.1,.2,.26):sd<.7?vec3(.13,.2,.2):vec3(.16,.17,.2);
  float lobby=step(rT,.5);
  float spand=(1.-lobby)*step(fvT,.9)+step(floors-.5,rT)*step(.2,fvT);
  float mull=smoothstep(.05+aw0,.05-aw0*.0,min(mu,mpw-mu))*0.+step(min(mu,mpw-mu),.045+aw0*.5);
  float slab=step(fvT,.12)*step(.5,rT);
  float cr=h21(vec2(mi+floor(mi/3.)*0.,rT*5.+sd*77.)),cg=h21(vec2(floor(mi/3.),rT*5.+sd*77.));
  float ex=fvT/fhT;vec3 refl=skyc(reflect(vd,N0))*(.55+.35*pow(1.-sat(-dot(vd,N0)),2.))*(1.-uNight*.85);
  vec3 rmc=tint*(.4+.6*(1.-ex*.5))*(.7+.5*cr);
  // blinds in some cells
  float bl=step(.78,cr)*step(.5,fvT/fhT)*.0+step(.8,cr)*step(.35,ex);rmc=mix(rmc,vec3(.5,.5,.48)*.5,bl*.8);
  vec3 gl=mix(rmc,refl,.35+.45*pow(1.-sat(-dot(vd,N0)),3.));
  vec3 spc=tint*.55+vec3(.04);spc*=.85+.2*step(.5,fract(u/mpw*.5));
  c=mix(gl,spc,sat(spand));c=mix(c,vec3(.55,.56,.57)*.6,max(mull,slab));
  bL=.25;bR=mix(.06,.5,max(max(mull,slab),spand));bN=vec3(0,0,1);bAO=1.;bM=0.;
  float litc=step(.68,cg)*(1.-spand)*(1.-lobby*.0)*(1.-bl*.6);
  vec3 wcT=roomLamp(fract(cg*37.));
  float gr=sat(ex);bE+=litc*uNight*wcT*.07*(.5+.8*cr)*(.4+.9*gr)*(1.-.5*step(.6,fract(ex*9.+cr*3.))*step(.5,cg))*(1.-max(mull,slab))*(1.-farK*.8)+farK*uNight*.33*.04*vec3(1.,.8,.55)*(1.-spand)*(.6+.8*vn(vec2(mi*.2,rT*.9)));
  if(lobby>.5&&v<G0+2.6){c=mix(c,vec3(.04),.0);bE+=uNight*vec3(1.,.8,.5)*.05*step(mull+slab,.5)*step(.3,fract(sd*9.));}
 }
 }
 // weathering: vertical streaks, soot under ledges, damp at the base
 float stk=vn(vec2(vU.x*7.+sd*30.,vU.y*.35));c*=1.-.14*smoothstep(.55,.9,stk)*smoothstep(0.,3.,H-vU.y);
 c*=mix(.72,1.,smoothstep(0.,1.6,vU.y))*(.9+.2*fbm(vU*vec2(.5,.09)+sd*9.))*(.93+.1*h21(floor(vU*vec2(3.,2.2))+sd*7.)*step(vI.x,1.5));
}
// rain: brick, siding and roofs go darker and a little glossy, more at the foot of a wall where it splashes
{ float wk=(kind==0||kind==2||kind==1||kind==3||kind==7)?1.:0.; float splash=1.-smoothstep(0.,2.5,vU.y); c*=1.-uWetB*wk*(.34+.16*splash*float(wallk)); bR=mix(bR,min(bR,kind==0||kind==2?.6:.42),uWetB*wk*.7); }
diffuseColor.rgb*=c;`;

export const FRAG_NORMAL = `vec3 Tn=Tu;vec3 upn=vec3(0,1,0);if(kind==1||kind==3||kind==7){Tn=normalize(cross(vec3(0,1,0),N0)+vec3(1e-5));upn=normalize(cross(N0,Tn));}
vec3 wn=normalize(Tn*bN.x*.8+upn*bN.y*.8+N0*max(.2,bN.z));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);`;
/** Lamp light at night, added after the lit colour (see props_mat.ts). */
export const FRAG_LAMP = `outgoingLight+=lampLight(vWp,normalize(vWn))*diffuseColor.rgb*.3183*bL;
#include <opaque_fragment>`;
