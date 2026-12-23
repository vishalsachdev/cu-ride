// Ground and blade shaders share linear albedo. The classifier leaves ambiguous
// cells at 0. There, use the older continuous aerial readings, with no species guess.
export const FIELD_GLSL = `
vec3 fieldTone(float land,float tone,float green){
  vec3 straw=vec3(.31,.208,.075);
  vec3 crop=vec3(.108,.189,.043);
  vec3 earth=vec3(.135,.083,.048);
  float light=.79+.38*tone;
  if(land==4.)return earth*light;
  if(land==8.)return straw*light;
  if(land==9.)return crop*light;
  vec3 dry=mix(earth,straw,smoothstep(.24,.72,tone));
  return mix(dry,crop,smoothstep(.54,.78,green))*light;
}
`;
