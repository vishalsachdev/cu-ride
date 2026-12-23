/**
 * Rooms behind the glass of hero landmarks, drawn in the pane itself: one ray per pixel into a box, no texture, no extra geometry. tools/hero/glass.mjs stores the box of every window in the
 * attributes that glass does not use (see its header): a window of its own, a glass wall cut into storeys and rooms, or a hall given in tools/hero/extras.json with galleries on its back wall.
 * Every room has its own light (2900 to 4500 K, brightness, blinds, dark ones), walls, door, board, shelves and furniture, seeded by its place, so nothing repeats and the middle level shows the same room.
 * Details narrower than a pixel fade into their mean, so there is no shimmer at a distance.
 */
export const INTERIOR = `
float rH(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float pb(float x,float a,float b,float w){return clamp((x-a)/w+.5,0.,1.)-clamp((x-b)/w+.5,0.,1.);}   // 1 between a and b, averaged over the pixel w
vec3 rTone(float k){return mix(vec3(1.,.55,.26),vec3(1.,.80,.62),k);}
float rNear(float d){return 1.-.42*exp(-max(d,0.)*2.2);}   // corners are darker
/** p on the glass and d the ray, both in the frame of the room (x along the glass, y up, z inwards), B its size. rgb = surface lit by the lamps of the room, a = depth of the hit */
vec4 roomIn(vec2 p,vec3 d,vec3 B,vec2 s,float px,float lampOn){
float h1=rH(s),h2=rH(s+17.3),h3=rH(s+31.7),h4=rH(s+47.9);vec3 a=max(abs(d),vec3(1e-3));
float tx=(d.x>0.?B.x-p.x:p.x)/a.x,ty=(d.y>0.?B.y-p.y:p.y)/a.y,tz=B.z/a.z,t=max(min(tx,min(ty,tz)),0.);
vec3 q=vec3(p,0.)+d*t;float w=px*(1.+t*.12)+.012;vec3 wall=mix(vec3(.72,.68,.60),vec3(.58,.62,.62),h1),c;if(h2>.78)wall=mix(vec3(.50,.27,.18),vec3(.26,.36,.42),step(.89,h2));
float L,ex=min(q.x,B.x-q.x),ey=min(q.y,B.y-q.y),ez=B.z-q.z;
if(ty<=tx&&ty<=tz){
if(d.y>0.){float r=pb(abs(q.x-B.x*.5),B.x*.24-.16,B.x*.24+.16,w)*pb(abs(fract(q.z/2.3+h4)-.5)*2.3,-.62,.62,w);c=vec3(.62)*.62*rNear(min(ex,ez))+vec3(.25+4.*lampOn)*r;L=1.;}
else{c=h3>.5?vec3(.27,.17,.09):vec3(.15,.16,.17);L=.85*rNear(min(ex,ez));}
}else if(tz<=tx){
c=wall;float x0=.2+h4*max(B.x-1.4,0.),x1=B.x-x0-.6;
c=mix(c,h1>.5?vec3(.20,.12,.07):vec3(.42,.42,.40),pb(q.x,x0,x0+.95,w)*pb(q.y,-1.,2.1,w));
if(h3<.34)c=mix(c,vec3(.85,.88,.88),pb(q.x,x1-1.1,x1+1.1,w)*pb(q.y,.95,2.05,w));
else if(h3<.62){float sh=pb(q.x,x1-1.2,x1+1.2,w)*pb(q.y,-1.,2.,w);float row=pb(abs(fract(q.y/.36)-.5)*.36,.15,1.,w);vec3 bk=mix(vec3(.30,.20,.13),mix(vec3(.45,.16,.10),vec3(.16,.24,.30),rH(floor(vec2(q.x*9.,q.y/.36))+s)),smoothstep(.16,.05,w));c=mix(c,mix(bk,vec3(.12,.08,.05),row),sh);}
else c=mix(c,mix(vec3(.10,.16,.20),vec3(.55,.35,.12),h2),pb(q.x,x1-.45,x1+.45,w)*pb(q.y,1.25,2.,w));
L=(.62+.3*clamp(q.y/B.y,0.,1.))*rNear(min(ex,ey));
}else{c=wall*.92;L=(.56+.3*clamp(q.y/B.y,0.,1.))*rNear(min(ez,ey));}
float zf=1.1+1.3*h4,tf=zf/a.z;
if(tf<t){vec2 f=p+d.xy*tf;float cl=floor(f.x/1.15+h1*5.),r=rH(vec2(cl,h2*91.)+s),top=r<.35?0.:.74+.5*fract(r*7.);if(f.y<top){float sq=pb(abs(fract(f.x/1.15+h1*5.)-.5)*1.15,-.5,.5,w);c=mix(c,mix(vec3(.09,.075,.06),vec3(.20,.15,.11),fract(r*13.)),sq);L=mix(L,.5+.25*smoothstep(top-.1,top,f.y),sq);q.z=mix(q.z,zf,sq);}}
return vec4(c*L*(1.-.22*q.z/B.z),q.z);}
/** a tall hall between the corners lo and hi, storeys S high (galleries on the wall opposite the glass) */
vec4 hallIn(vec3 p,vec3 n,vec3 v,vec3 lo,vec3 hi,float S,float warm,float px){
vec3 a=max(abs(v),vec3(1e-3)),T=max(mix(p-lo,hi-p,step(0.,v))/a,vec3(0.));bool ax=abs(n.z)>abs(n.x);
float va=ax?a.z:a.x,tb=ax?T.z:T.x,ts=ax?T.x:T.z,t=min(tb,min(ts,T.y)),D=tb*va,L;vec3 q=p+v*t,c;float w=px*(1.+t*.05)+.012;
float u=ax?q.x:q.z,yy=q.y-lo.y,z=min(t*va,D);vec3 wall=mix(vec3(.62,.62,.58),vec3(.60,.49,.38),warm);
// round columns 3.4 m behind the glass
float tc=3.4/va;if(D>9.&&tc<t){vec3 e=p+v*tc;float x=(ax?e.x-lo.x:e.z-lo.z),k=(fract(x/7.4)-.5)*7.4;float o=pb(k,-.34,.34,w);if(o>.5)return vec4(vec3(.70,.68,.64)*(.42+.38*clamp(.5-k*1.2,0.,1.)),3.4);}
float t1=max(D-3.,0.)/va;bool gal=hi.y-lo.y>S*1.4&&min(ts,T.y)>t1;
if(gal){
vec3 e=p+v*t1;float y=(e.y-lo.y)/S,k=floor(y),f=(y-k)*S,x=ax?e.x:e.z;float rail=0.;
if(f>S-.42)return vec4(vec3(.74,.73,.70)*.85,D-3.);                                                 // edge of the floor above
if(k>.5&&f<1.06){if(f>.98)return vec4(vec3(.10,.09,.08),D-3.);rail=.30+.5*pb(abs(fract(x/1.5)-.5)*1.5,-.03,.03,w);}   // glass rail with posts
float y2=(yy)/S,k2=floor(y2);float bright=(.42+.75*rH(vec2(k,3.7)+lo.xz))*(.72+.4*rH(vec2(floor(x/7.4),k)+lo.zx));
if(k2!=k){float up=v.y>0.?k+1.:k,tt=(lo.y+up*S-p.y)/v.y;vec3 g=p+v*tt;float gx=ax?g.x:g.z;c=v.y>0.?vec3(.56)*.62+vec3(3.4)*pb(abs(fract(gx/2.2)-.5)*2.2,-.45,.45,w)*pb(abs(tt*va-(D-1.5)),-.1,.1,w):vec3(.24,.17,.11);L=bright;z=tt*va;}
else{float fy=(y2-k2)*S,cl=floor(u/3.7),r=rH(vec2(cl,k2*7.+1.)+lo.xz),xx=(fract(u/3.7)-.5)*3.7;c=wall;
if(r<.3)c=mix(c,vec3(.17,.10,.06),pb(xx,-.95,.95,w)*pb(fy,-1.,2.15,w));
else if(r<.62)c=mix(c,rTone(fract(r*31.))*(fract(r*13.)<.35?.06:.35+1.1*fract(r*17.)),pb(xx,-1.45,1.45,w)*pb(fy,.05,2.7,w)*(1.-.75*pb(abs(xx),-.04,.04,w)));   // a lit office front
else if(r<.8)c=mix(c,mix(vec3(.62,.30,.10),vec3(.12,.22,.30),fract(r*23.)),pb(xx,-.8,.8,w)*pb(fy,1.,2.3,w));
L=bright*(.45+.55*smoothstep(0.,S,fy))*(1.-.5*exp(-(S-.42-fy)*1.6));}
c=mix(c*L,vec3(.36,.38,.38)*bright,rail);return vec4(c,z);}
if(t==T.y){float x2=u;if(v.y>0.){vec2 g=(fract(vec2(u,z)/2.9)-.5)*2.9;float o=pb(length(g),-.17,.17,w)*(w<.7?1.:.35);c=mix(vec3(.50,.50,.48),vec3(.46,.27,.13),warm)*.55+vec3(7.)*o;L=1.;}
else{float j=pb(abs(fract(u/2.4)-.5)*2.4,-.03,.03,w);c=vec3(.30,.27,.23)*(1.-.35*j);L=(.75+.4*smoothstep(D*.4,D,z))*(1.-.45*smoothstep(1.3,.2,abs(z-D*.45))*step(.5,rH(vec2(floor(u/2.1),5.)+lo.zx)));}}
else{c=wall;L=.5+.35*clamp(yy/(hi.y-lo.y),0.,1.);if(t==tb){float cl=floor(u/5.3),r=rH(vec2(cl,9.)+lo.xz),xx=(fract(u/5.3)-.5)*5.3;
if(r<.5)c=mix(c,vec3(.17,.10,.06),pb(xx,-1.,1.,w)*pb(yy,-1.,2.3,w));else if(r<.8)c=mix(c,mix(vec3(.62,.28,.10),vec3(.10,.22,.32),fract(r*23.)),pb(xx,-1.3,1.3,w)*pb(yy,1.,2.5,w));}
L*=rNear(hi.y-q.y)*rNear(yy);}
// people-high things on the floor: benches, desks, plants
float tf=(D*.45)/va;if(tf<t){vec3 e=p+v*tf;float x=ax?e.x:e.z,y=e.y-lo.y,cl=floor(x/2.1),r=rH(vec2(cl,5.)+lo.zx);if(r>.5&&y<.5+.9*fract(r*9.)&&abs(fract(x/2.1)-.5)<.36){c=mix(vec3(.16,.10,.06),vec3(.10,.13,.15),fract(r*5.));L=.45+.4*smoothstep(.12,0.,.5+.9*fract(r*9.)-y);z=D*.45;}}
return vec4(c*L,z);}
/** light coming out through the glass. el = lamps on (0 by day .. 1), sky = daylight in the rooms */
vec3 winRoom(float el,float sky){
vec3 n=normalize(vHn),t=normalize(vec3(n.z,0.,-n.x)+vec3(1e-5,0.,0.)),e=vHw-cameraPosition;float dist=length(e);vec3 v=e/dist;float px=dist*.0013;
int m=int(vHs.x*255.+.5);float hb=floor(vHs.y*255.+.5);vec3 d=vec3(dot(v,t),v.y,max(-dot(v,n),.06)),B,sun=vec3(.80,.92,1.);vec4 r;vec2 p,s;float on,tone,gain=1.;
if(uRooms<.5)m=170;
if(m>=250){vec4 A=uHallA[m-250],Z=uHallB[m-250];r=hallIn(vHw-uOrg,n,v,A.xyz,Z.xyz,A.w,Z.w,px);return r.rgb*(rTone(.62-.4*Z.w)*el*.155+sun*sky*(.15+.85*exp(-r.a*.17)));}
if(m==0)return rTone(.5)*el*(hb<=87.?.07:.004)+sun*sky*.3;
float u=vHu.x,y=vHu.y;
if(m<=120){float h=float(m)*.05,sill=h<2.6?.9:.1;s=vec2(hb,hb*.37+3.);B=vec3(4.4+1.6*rH(s+5.),h+sill+.35,3.6+3.4*rH(s+9.));p=vec2(clamp(u+B.x*(.35+.3*rH(s+2.)),.02,B.x-.02),y+sill);on=step(hb,87.5);}
else{float FH=2.5+float(m-128)/22.,lit=floor(hb/16.)/15.,sd=mod(hb,16.);if(uRooms<.5){vec3 o=vHw-uOrg;u=dot(o,t);y=o.y;FH=4.2;lit=.4;sd=3.;}
vec2 cl=floor(vec2(u/5.2,y/FH));p=vec2(u,y)-cl*vec2(5.2,FH);s=cl+vec2(sd*13.+dot(floor(n.xz*3.+.5),vec2(5.,11.)),sd*7.);
float w=px+.01,sl=pb(p.y,-1.,.16,w)+pb(p.y,FH-.30,FH+1.,w);if(sl>.5)return rTone(.5)*el*.006+sun*sky*.12;                                                       // edge of the floor slab
B=vec3(5.2,FH-.30,4.5+5.*rH(s+9.));p.y=clamp(p.y,.01,B.y-.01);on=step(rH(s+61.),lit*.96+.02);}
tone=rH(s+71.);gain=.45+1.0*rH(s+83.);r=roomIn(p,d,B,s,px,on);vec3 lamp=rTone(tone);
float b=rH(s+97.);if(b<.36){float ln=B.y*(1.-(.25+.7*b/.36)*.72);float k=pb(p.y,ln,B.y+1.,px+.01);float sh=.80+.20*mix(.5,pb(abs(fract(p.y/.09)-.5),-.25,.25,(px+.004)/.09),smoothstep(.09,.03,px));r.rgb=mix(r.rgb,vec3(.44,.40,.33)*sh*(on>.5?1.:1.6),k);r.a=mix(r.a,0.,k);}   // a blind, part of the way down
return r.rgb*(lamp*el*(on>.5?gain*.155:.0035)+sun*sky*(.10+.90*exp(-r.a*.42)));}`;
/** the far level: lit windows as dots of about the right size and colour */
export const FAR_GLOW = `float fH(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 farGlow(){vec3 n=normalize(vHn);vec2 c=floor(vec2(dot(vHw,vec3(n.z,0.,-n.x))/4.3,vHw.y/4.1));float r=fH(c),k=fract(r*37.);return mix(vec3(1.,.55,.26),vec3(1.,.80,.62),k)*(r<.42?.03+.06*fract(r*91.):.002);}`;
