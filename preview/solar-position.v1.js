/**
 * NOAA solar position for a real site and local civil time.
 * Azimuth is clockwise from geographic north; elevation is above horizon.
 * The timezone offset is east-positive (UTC+3 is +3).
 */
const DEG=Math.PI/180, RAD=180/Math.PI;
const mod=(v,n)=>((v%n)+n)%n;

export function calculateSolarPosition({year,month,day,hour,latitude,longitude,timeZoneOffsetHours=0}={}){
  const values=[year,month,day,hour,latitude,longitude,timeZoneOffsetHours].map(Number);
  if(!values.every(Number.isFinite))throw new TypeError('Finite date, time, location and timezone values are required.');
  const [y,mo,d,localHour,lat,lon,tz]=values;
  if(!Number.isInteger(y)||!Number.isInteger(mo)||mo<1||mo>12||
     !Number.isInteger(d)||d<1||d>31||Math.abs(lat)>90||
     Math.abs(lon)>180||Math.abs(tz)>14||localHour<0||localHour>24){
    throw new RangeError('Solar date, time, latitude, longitude or timezone is out of range.');
  }
  const utcMillis=Date.UTC(y,mo-1,d)+localHour*3600000-tz*3600000;
  const jd=utcMillis/86400000+2440587.5;
  const t=(jd-2451545)/36525;
  const l0=mod(280.46646+t*(36000.76983+t*0.0003032),360);
  const meanAnomaly=357.52911+t*(35999.05029-0.0001537*t);
  const eccentricity=0.016708634-t*(0.000042037+0.0000001267*t);
  const m=meanAnomaly*DEG;
  const center=Math.sin(m)*(1.914602-t*(0.004817+0.000014*t))+
    Math.sin(2*m)*(0.019993-0.000101*t)+Math.sin(3*m)*0.000289;
  const omega=(125.04-1934.136*t)*DEG;
  const lambda=l0+center-0.00569-0.00478*Math.sin(omega);
  const meanObliquity=23+(26+(21.448-t*(46.815+t*(0.00059-t*0.001813)))/60)/60;
  const obliquity=meanObliquity+0.00256*Math.cos(omega);
  const declination=Math.asin(Math.sin(obliquity*DEG)*Math.sin(lambda*DEG));
  const yTerm=Math.tan(obliquity*DEG/2)**2;
  const l0Rad=l0*DEG;
  const equationOfTimeMinutes=4*RAD*(
    yTerm*Math.sin(2*l0Rad)-2*eccentricity*Math.sin(m)+
    4*eccentricity*yTerm*Math.sin(m)*Math.cos(2*l0Rad)-
    0.5*yTerm*yTerm*Math.sin(4*l0Rad)-1.25*eccentricity*eccentricity*Math.sin(2*m)
  );
  const solarMinutes=mod(localHour*60+equationOfTimeMinutes+4*lon-60*tz,1440);
  let hourAngleDegrees=solarMinutes/4-180;
  if(hourAngleDegrees < -180)hourAngleDegrees+=360;
  const ha=hourAngleDegrees*DEG,latRad=lat*DEG;
  const cosZenith=Math.max(-1,Math.min(1,
    Math.sin(latRad)*Math.sin(declination)+
    Math.cos(latRad)*Math.cos(declination)*Math.cos(ha)
  ));
  const elevationDegrees=90-Math.acos(cosZenith)*RAD;
  const azimuthDegrees=mod(Math.atan2(
    Math.sin(ha),
    Math.cos(ha)*Math.sin(latRad)-Math.tan(declination)*Math.cos(latRad)
  )*RAD+180,360);
  return {
    azimuthDegrees,elevationDegrees,declinationDegrees:declination*RAD,
    equationOfTimeMinutes,apparentSolarTimeHours:solarMinutes/60,julianDay:jd
  };
}

export function kelvinToLinearRgb(kelvin){
  const temperature=Math.max(1000,Math.min(40000,Number(kelvin)))/100;
  let red,green,blue;
  if(temperature<=66){
    red=255;
    green=99.4708025861*Math.log(temperature)-161.1195681661;
    blue=temperature<=19?0:138.5177312231*Math.log(temperature-10)-305.0447927307;
  }else{
    red=329.698727446*Math.pow(temperature-60,-0.1332047592);
    green=288.1221695283*Math.pow(temperature-60,-0.0755148492);
    blue=255;
  }
  return [red,green,blue].map(v=>Math.max(0,Math.min(255,v))/255).map(v=>
    v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4)
  );
}

export function geographicSunToSceneDirection(THREE,azimuthDegrees,elevationDegrees,northOffsetDegrees=0){
  if(!THREE?.Vector3)throw new TypeError('THREE.Vector3 is required.');
  const az=(Number(azimuthDegrees)+Number(northOffsetDegrees))*DEG;
  const el=Number(elevationDegrees)*DEG;
  if(!Number.isFinite(az)||!Number.isFinite(el))throw new TypeError('Sun angles must be finite.');
  const horizontal=Math.cos(el);
  // Scene -Z is north at offset 0; positive offset turns north clockwise toward +X.
  return new THREE.Vector3(Math.sin(az)*horizontal,Math.sin(el),-Math.cos(az)*horizontal).normalize();
}
