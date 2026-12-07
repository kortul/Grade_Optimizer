import * as THREE from 'three';

const SEND_INTERVAL_MS = 40;
const MAX_OUTGOING_BUFFERED_BYTES = 12 * 1024;
const FULL_RETRY_BASE_MS = 2500;
const FULL_RETRY_MAX_MS = 10000;
const STALE_PEER_MS = 45000;
const LEAVE_GRACE_MS = 8000;
const HEARTBEAT_INTERVAL_MS = 2000;
const HEARTBEAT_TIMEOUT_MS = 10000;
const MAX_VISIBLE_MARKERS = 40;
const JOINT_FLOATS = 72;
const JOINTS_PER_NODE = 6;

function getSessionClientId() {
  // Generate once per live page instance, not from sessionStorage: duplicated
  // browser tabs may inherit a copied sessionStorage and must remain distinct.
  return crypto.randomUUID().toLowerCase();
}

function normalizeEndpoint(value) {
  let url=String(value||'').trim();
  if(!url)return '';
  if(/^https?:\/\//i.test(url))url=url.replace(/^http/i,'ws');
  if(!/^wss?:\/\//i.test(url))url='wss://'+url;
  url=url.replace(/\/+$/,'');
  if(!/\/ws$/i.test(url))url+='/ws';
  return url;
}

function cloneModel(source) {
  const root=source?source.clone(true):new THREE.Group();
  root.position.set(0,0,0);
  root.quaternion.identity();
  const materials=new Set();
  root.traverse(object=>{
    object.visible=true;
    if(!object.isMesh||!object.material)return;
    const cloneMaterial=material=>{
      if(!material?.clone)return material;
      const copy=material.clone();
      materials.add(copy);
      // First person hides the local avatar by fading its materials.
      if(copy.opacity<=0.01){
        copy.opacity=1;copy.transparent=false;copy.depthWrite=true;copy.needsUpdate=true;
      }
      return copy;
    };
    object.material=Array.isArray(object.material)?object.material.map(cloneMaterial):cloneMaterial(object.material);
    object.castShadow=true;object.receiveShadow=true;
  });
  return {root,dispose(){materials.forEach(material=>material.dispose?.());materials.clear();}};
}

function makeDrone() {
  const root=new THREE.Group();
  root.name='GO_RemoteDrone';
  const frame=new THREE.MeshStandardMaterial({color:0x283846,roughness:0.42,metalness:0.55});
  const accent=new THREE.MeshStandardMaterial({color:0x75c7ee,roughness:0.32,metalness:0.42,emissive:0x16384a});
  const warning=new THREE.MeshStandardMaterial({color:0xf39a51,roughness:0.4,metalness:0.25});
  const black=new THREE.MeshStandardMaterial({color:0x111a21,roughness:0.5,metalness:0.25});
  const geometries=[],rotors=[],materials=[frame,accent,warning,black];
  const add=(geometry,material,position,parent=root)=>{
    geometries.push(geometry);
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.copy(position);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(0.34,0.105,0.31),frame,new THREE.Vector3(0,0,0));
  add(new THREE.BoxGeometry(0.19,0.07,0.20),accent,new THREE.Vector3(0,0.035,-0.035));
  const lens=add(new THREE.SphereGeometry(0.075,14,10),black,new THREE.Vector3(0,-0.035,-0.17));
  lens.scale.set(1.15,0.8,0.78);
  const armA=add(new THREE.BoxGeometry(0.78,0.035,0.052),frame,new THREE.Vector3(0,0.025,0));
  armA.rotation.y=Math.PI*0.25;
  const armB=add(new THREE.BoxGeometry(0.78,0.035,0.052),frame,new THREE.Vector3(0,0.025,0));
  armB.rotation.y=-Math.PI*0.25;
  for(const x of [-0.265,0.265])for(const z of [-0.265,0.265]){
    const motor=new THREE.Group();motor.position.set(x,0.045,z);root.add(motor);
    add(new THREE.CylinderGeometry(0.052,0.056,0.07,12),black,new THREE.Vector3(0,0.04,0),motor);
    const rotor=new THREE.Group();rotor.position.y=0.085;motor.add(rotor);
    const bladeA=add(new THREE.BoxGeometry(0.27,0.009,0.034),accent,new THREE.Vector3(0,0,0),rotor);
    bladeA.rotation.y=0.18;
    const bladeB=add(new THREE.BoxGeometry(0.27,0.009,0.034),accent,new THREE.Vector3(0,0,0),rotor);
    bladeB.rotation.y=Math.PI*0.5+0.18;
    add(new THREE.SphereGeometry(0.024,10,8),warning,new THREE.Vector3(0,0.008,0),rotor);
    rotors.push(rotor);
    const leg=add(new THREE.CylinderGeometry(0.012,0.015,0.16,7),frame,new THREE.Vector3(x*0.68,-0.095,z*0.68));
    leg.rotation.z=Math.sign(x)*0.22;
    add(new THREE.SphereGeometry(0.025,8,6),warning,new THREE.Vector3(x*0.68,-0.17,z*0.68));
  }
  root.scale.setScalar(2.7);
  return {root,rotors,dispose(){geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}};
}

function makeOverviewCamera() {
  const root=new THREE.Group();
  root.name='GO_RemoteOverviewCamera';
  const cameraBody=new THREE.Group();
  cameraBody.scale.setScalar(9);
  root.add(cameraBody);
  const body=new THREE.MeshStandardMaterial({color:0x203747,roughness:0.42,metalness:0.52});
  const trim=new THREE.MeshStandardMaterial({color:0x5bbfe8,roughness:0.3,metalness:0.35,emissive:0x12384a});
  const glass=new THREE.MeshStandardMaterial({color:0x9ae6ff,roughness:0.18,metalness:0.35,emissive:0x286b86});
  const beamMaterial=new THREE.LineBasicMaterial({color:0x65cfff,transparent:true,opacity:0.82,depthWrite:false});
  const geometries=[new THREE.BoxGeometry(0.58,0.34,0.38),new THREE.CylinderGeometry(0.105,0.13,0.20,16),new THREE.SphereGeometry(0.09,14,10),new THREE.ConeGeometry(0.22,0.7,8)];
  const materials=[body,trim,glass,beamMaterial];
  const housing=new THREE.Mesh(geometries[0],body);
  cameraBody.add(housing);
  const barrel=new THREE.Mesh(geometries[1],trim);
  barrel.rotation.x=-Math.PI/2;
  barrel.position.set(0,0,-0.27);
  cameraBody.add(barrel);
  const lens=new THREE.Mesh(geometries[2],glass);
  lens.position.set(0,0,-0.39);
  cameraBody.add(lens);
  const direction=new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,-1.5),new THREE.Vector3(0,0,-20)]),
    beamMaterial
  );
  geometries.push(direction.geometry);
  root.add(direction);
  const arrow=new THREE.Mesh(geometries[3],trim);
  arrow.rotation.x=-Math.PI/2;
  arrow.position.set(0,0,-20);
  root.add(arrow);
  return {
    root,
    dispose(){
      geometries.forEach(geometry=>geometry.dispose());
      materials.forEach(material=>material.dispose());
    }
  };
}

function makeNameLabel(name) {
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=112;
  const ctx=canvas.getContext('2d');
  if(ctx){
    ctx.fillStyle='rgba(9,17,25,0.86)';ctx.strokeStyle='rgba(185,216,239,0.7)';ctx.lineWidth=3;
    ctx.beginPath();
    if(typeof ctx.roundRect==='function')ctx.roundRect(8,8,496,96,22);else ctx.rect(8,8,496,96);
    ctx.fill();ctx.stroke();ctx.fillStyle='#f1f7fc';ctx.font='bold 38px system-ui,sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(name||'Лыжник').slice(0,20),256,57,450);
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.SpriteMaterial({map:texture,transparent:true,depthWrite:false,depthTest:false,toneMapped:false});
  const sprite=new THREE.Sprite(material);sprite.scale.set(6.5,1.44,1);sprite.renderOrder=50;
  return {sprite,dispose(){texture.dispose();material.dispose();}};
}

function makeFlagNumberLabel(number) {
  const canvas=document.createElement('canvas');
  canvas.width=128;canvas.height=128;
  const context=canvas.getContext('2d');
  if(context){
    context.fillStyle='rgba(12,22,31,0.94)';
    context.strokeStyle='rgba(255,214,145,0.96)';
    context.lineWidth=8;
    context.beginPath();context.arc(64,64,54,0,Math.PI*2);context.fill();context.stroke();
    context.fillStyle='#fff7e8';
    context.font='800 68px system-ui,sans-serif';
    context.textAlign='center';context.textBaseline='middle';
    context.fillText(String(number),64,66,94);
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.SpriteMaterial({map:texture,transparent:true,depthWrite:false,depthTest:false,toneMapped:false});
  const sprite=new THREE.Sprite(material);
  sprite.scale.set(0.72,0.72,1);sprite.renderOrder=51;
  return {sprite,dispose(){texture.dispose();material.dispose();}};
}
function makeFlagMarker(number=1){
  const root=new THREE.Group();root.name='GO_SharedFlagMarker';
  const geometries=[],materials=[
    new THREE.MeshStandardMaterial({color:0x263d4d,roughness:0.5,metalness:0.28}),
    new THREE.MeshStandardMaterial({color:0xffb64b,roughness:0.48,metalness:0.12,side:THREE.DoubleSide,emissive:0x5c2a05}),
    new THREE.MeshBasicMaterial({color:0xffd58b,transparent:true,opacity:0.88,side:THREE.DoubleSide})
  ];
  const add=(geometry,material,position)=>{geometries.push(geometry);const mesh=new THREE.Mesh(geometry,material);mesh.position.copy(position);mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);return mesh;};
  const ring=add(new THREE.TorusGeometry(0.42,0.025,6,24),materials[2],new THREE.Vector3(0,0.035,0));ring.rotation.x=Math.PI/2;
  add(new THREE.CylinderGeometry(0.022,0.035,1.65,8),materials[0],new THREE.Vector3(0,0.84,0));
  const flag=new THREE.BufferGeometry();flag.setAttribute('position',new THREE.Float32BufferAttribute([0,1.62,0,0.72,1.43,0,0,1.20,0],3));flag.setIndex([0,1,2]);flag.computeVertexNormals();
  add(flag,materials[1],new THREE.Vector3(0,0,0));add(new THREE.SphereGeometry(0.065,10,8),materials[1],new THREE.Vector3(0,1.69,0));
  let labelNumber=Math.max(1,Math.min(10,Math.floor(Number(number)||1)));
  let label=makeFlagNumberLabel(labelNumber);
  const attach=next=>{next.sprite.position.set(0,2.28,0);root.add(next.sprite);};attach(label);
  root.scale.setScalar(7);
  return {root,setNumber(nextNumber){
    const n=Math.max(1,Math.min(10,Math.floor(Number(nextNumber)||1)));
    if(n===labelNumber)return;
    root.remove(label.sprite);label.dispose();labelNumber=n;label=makeFlagNumberLabel(labelNumber);attach(label);
  },dispose(){label.dispose();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}};
}

function makeDroneObserverBeacon() {
  const root=new THREE.Group();
  root.name='GO_RemoteDroneObserverBeacon';
  const material=new THREE.LineBasicMaterial({color:0x70e6ff,transparent:true,opacity:0.88,depthTest:false,depthWrite:false});
  const glow=new THREE.MeshBasicMaterial({color:0x70e6ff,transparent:true,opacity:0.78,depthTest:false,depthWrite:false});
  const stemGeometry=new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0,0.2,0),new THREE.Vector3(0,6.2,0)
  ]);
  const stem=new THREE.Line(stemGeometry,material);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(0.72,0.075,8,28),glow);
  ring.rotation.x=Math.PI/2;
  ring.position.y=6.2;
  const beacon=new THREE.Mesh(new THREE.SphereGeometry(0.19,12,10),glow);
  beacon.position.y=6.2;
  root.add(stem,ring,beacon);
  root.visible=false;
  return {
    root,
    dispose(){
      stemGeometry.dispose();
      ring.geometry.dispose();
      beacon.geometry.dispose();
      material.dispose();
      glow.dispose();
    }
  };
}

// Keep shared ruler text consistent with the local ruler, independent of player label settings.
const SHARED_MEASUREMENT_LABEL_OPACITY=0.95;
function makeSharedMeasurementVisual(measurement) {
  const root=new THREE.Group();
  root.name='GO_SharedMeasurement_'+measurement.ownerId;
  const geometries=[],materials=[],textures=[];
  const addPoint=(position)=>{
    const geometry=new THREE.SphereGeometry(1.1,12,12);
    const material=new THREE.MeshBasicMaterial({color:0xffd54a,depthTest:false,depthWrite:false});
    geometries.push(geometry);materials.push(material);
    const marker=new THREE.Mesh(geometry,material);marker.position.copy(position);root.add(marker);
  };
  const addLabel=(text,position,{small=false}={})=>{
    const canvas=document.createElement('canvas');
    canvas.width=small?320:900;canvas.height=96;
    const context=canvas.getContext('2d');
    context.fillStyle='rgba(0,0,0,0.58)';context.fillRect(0,0,canvas.width,canvas.height);
    context.fillStyle='#ffe16a';
    context.font=(small?'bold 38px':'bold 34px')+' sans-serif';
    context.textAlign='center';context.textBaseline='middle';
    context.fillText(text,canvas.width/2,canvas.height/2,canvas.width-24);
    const texture=new THREE.CanvasTexture(canvas);textures.push(texture);
    const material=new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,opacity:SHARED_MEASUREMENT_LABEL_OPACITY});
    materials.push(material);
    const sprite=new THREE.Sprite(material);
    sprite.scale.set(small?12:36,small?3.5:4.4,1);
    sprite.position.copy(position);sprite.renderOrder=12;root.add(sprite);
  };
  const points=measurement.points.map(point=>new THREE.Vector3(...point));
  points.forEach((point,index)=>{
    addPoint(point);
    addLabel('H '+point.y.toFixed(1),new THREE.Vector3(point.x,point.y+5,point.z),{small:true});
  });
  if(points.length===2){
    const [a,b]=points;
    const geometry=new THREE.BufferGeometry().setFromPoints([a,b]);
    const material=new THREE.LineDashedMaterial({color:0xffd54a,dashSize:4,gapSize:2.5,depthTest:false,depthWrite:false});
    geometries.push(geometry);materials.push(material);
    const line=new THREE.Line(geometry,material);line.computeLineDistances();line.renderOrder=11;root.add(line);
    const distance=a.distanceTo(b),horizontal=Math.hypot(b.x-a.x,b.z-a.z),deltaY=b.y-a.y;
    const angle=Math.atan2(Math.abs(deltaY),Math.max(horizontal,1e-6))*180/Math.PI;
    const midpoint=new THREE.Vector3().addVectors(a,b).multiplyScalar(0.5);
    midpoint.y+=7;
    addLabel(measurement.owner+' · '+distance.toFixed(1)+' м · '+angle.toFixed(1)+'° (Δh '+(deltaY>=0?'+':'')+deltaY.toFixed(1)+')',midpoint);
  }else{
    const point=points[0];
    addLabel(measurement.owner+' · измерение…',new THREE.Vector3(point.x,point.y+10,point.z));
  }
  return {
    root,
    dispose(){
      geometries.forEach(geometry=>geometry.dispose());
      materials.forEach(material=>material.dispose());
      textures.forEach(texture=>texture.dispose());
    }
  };
}


function compactMultiplayerState(state) {
  if (!state || typeof state !== 'object') return state;
  const round = (value, precision) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.round(number * precision) / precision : number;
  };
  const compactArray = (value, precision) =>
    Array.isArray(value) ? value.map(item => round(item, precision)) : value;
  const compactPose = Array.isArray(state.pose)
    ? state.pose.map((value, index) => round(value, index % 6 < 3 ? 1000 : 10000))
    : state.pose;
  return {
    mode: state.mode,
    p: compactArray(state.p, 1000),
    q: compactArray(state.q, 100000),
    v: compactArray(state.v, 100),
    pose: compactPose
  };
}

export class ResortMultiplayer {
  constructor({scene,endpoint,name,statusElement,statusTextElement,templateProvider,poseNodeNames=[]}) {
    this.scene=scene;this.endpoint=normalizeEndpoint(endpoint);this.clientId=getSessionClientId();
    const nameBase=String(name||'Лыжник').slice(0,14);
    this.name=(nameBase+'-'+this.clientId.replace(/-/g,'').slice(-4).toUpperCase()).slice(0,20);
    this.statusElement=statusElement||null;this.statusTextElement=statusTextElement||null;
    this.templateProvider=templateProvider||(()=>({}));this.poseNodeNames=poseNodeNames.slice();
    this.socket=null;this.id='';this.slot=null;this.connected=false;this.disposed=false;this.full=false;
    this.retries=0;this.reconnectTimer=null;this.lastSent=0;this.lastStatus='';this.lastClose=null;this.superseded=false;
    this.slotWaiters=new Set();this.sentStates=0;this.receivedStates=0;this.lastStateAt=0;this.lastPong=0;
    this.lastPingSentAt=0;this.lastSocketMessageAt=0;this.heartbeatProbeAt=0;this.heartbeatRecoveryCount=0;
    this.httpHealthInFlight=false;this.httpHealthLastCheckAt=0;this.httpHealthLastResultAt=0;this.httpHealthLatencyMs=null;this.httpHealthHttpStatus=null;this.httpHealthReachable=null;this.httpHealthOnlinePlayers=null;this.httpHealthMaxPlayers=null;this.httpHealthClientFound=null;this.httpHealthServerSelf=null;this.httpHealthError='';
    this.sessionSentBaseline=0;this.sessionReceivedBaseline=0;this.sessionStartedAt=0;this.lastHeartbeatTimeoutAt=0;
    this.stateSequence=0;this.lastStateAckAt=0;this.serverAcceptedStates=0;this.serverRejectedStates=0;
    this.serverReceivedStates=0;this.serverLastStateAt=0;this.serverLastStateSeq=0;this.serverLastMessageAt=0;this.serverLastStateRejectReason='';
    this.serverPeerCount=0;this.serverBroadcastPeers=0;this.serverBroadcastAttempts=0;this.serverLastRecipientBufferedBytes=0;this.serverMaxRecipientBufferedBytes=0;this.lastPayloadChars=0;this.lastSendError='';
    this.diagnosticsMode='A';
    this.diagnosticVisualsEnabled=true;
    this.diagnosticNetworkEnabled=true;
    this.heartbeatTimer=this.endpoint?setInterval(()=>this.sendHeartbeat(),HEARTBEAT_INTERVAL_MS):null;
    this.players=new Map();this.names=new Map();this.lastSeen=new Map();this.leaveTimers=new Map();
    this.markers=new Map();this.ownedMarkers=new Map();this.pendingMarkerChanges=new Map();this.markerSyncPending=false;this.markerSyncRevision=0;this.markerSyncSentRevision=0;this.onMarkersChanged=null;
    this.measurements=new Map();this.ownedMeasurement=null;this.measurementPending=false;this.measurementClearPending=false;this.measurementClearId='';this.measurementRevision=0;this.rttMs=null;this.lastBufferedAmount=0;this.droppedQueuedStates=0;this.serverDroppedBroadcasts=0;
    this.setStatus(this.endpoint?'connecting':'disabled');
  }

  setDiagnosticsMode(mode) {
    const next=String(mode||'A').toUpperCase();
    if(!['A','B','C'].includes(next))throw new RangeError('Multiplayer diagnostic mode must be A, B or C.');
    this.diagnosticsMode=next;
    this.diagnosticVisualsEnabled=next==='A';
    if(!this.diagnosticVisualsEnabled){
      for(const peer of this.players.values())peer.group.visible=false;
    }
    const showSharedVisuals=next!=='C';
    for(const marker of this.markers.values())marker.group.visible=showSharedVisuals;
    for(const measurement of this.measurements.values())measurement.group.visible=showSharedVisuals;
    const networkEnabled=next!=='C';
    if(!networkEnabled&&this.diagnosticNetworkEnabled){
      this.diagnosticNetworkEnabled=false;
      if(this.heartbeatTimer)clearInterval(this.heartbeatTimer);
      if(this.reconnectTimer)clearTimeout(this.reconnectTimer);
      this.heartbeatTimer=null;
      this.reconnectTimer=null;
      const socket=this.socket;
      this.socket=null;
      this.connected=false;
      this.slot=null;
      if(socket){
        socket.onopen=null;socket.onmessage=null;socket.onerror=null;socket.onclose=null;
        try{socket.close(1000,'Multiplayer performance diagnostic');}catch{}
      }
      this.setStatus('diagnostic-paused');
    }else if(networkEnabled){
      const shouldReconnect=!this.diagnosticNetworkEnabled;
      this.diagnosticNetworkEnabled=true;
      if(!this.heartbeatTimer&&this.endpoint){
        this.heartbeatTimer=setInterval(()=>this.sendHeartbeat(),HEARTBEAT_INTERVAL_MS);
      }
      if(shouldReconnect){
        this.setStatus('reconnecting');
        this.connect();
      }
    }
    return {
      mode:next,
      visualUpdatesEnabled:this.diagnosticVisualsEnabled,
      networkEnabled:this.diagnosticNetworkEnabled,
      connected:this.connected,
      remotePlayers:this.players.size,
      temporary:true
    };
  }

  connect() {
    if(this.disposed||!this.diagnosticNetworkEnabled||this.socket||this.superseded)return;
    if(!this.endpoint){this.setStatus('disabled');return;}
    this.setStatus(this.retries?'reconnecting':'connecting');
    let socket;
    try{
      const target=new URL(this.endpoint,window.location.href);
      target.searchParams.set('clientId',this.clientId);
      socket=new WebSocket(target.toString());
    }catch(error){this.scheduleReconnect();return;}
    this.socket=socket;
    socket.onopen=()=>{
      if(this.socket===socket&&!this.disposed)socket.send(JSON.stringify({t:'hello',name:this.name,clientId:this.clientId}));
    };
    socket.onmessage=event=>{
      if(this.socket===socket&&!this.disposed&&typeof event.data==='string'){
        this.lastSocketMessageAt=performance.now();
        this.onMessage(event.data);
      }
    };
    socket.onerror=()=>{try{socket.close();}catch{}};
    socket.onclose=event=>{
      if(this.socket!==socket)return;
      this.lastClose={code:event.code,reason:event.reason||'',wasClean:event.wasClean,at:Date.now()};
      console.warn('[Grade Optimizer multiplayer] WebSocket closed',this.lastClose);
      this.socket=null;this.connected=false;this.id='';this.slot=null;
      // A local transport reconnect does not mean every remote skier has left.
      // Keep their last transforms until the server's next welcome snapshot reconciles them.
      this.resolveSlotWaiters(null);
      if(this.disposed)return;
      if(event.code===4001){
        this.superseded=true;
        this.setStatus('replaced');
        return;
      }
      if(this.full){
        this.setStatus('full');
        this.scheduleReconnect();
        return;
      }
      this.setStatus('reconnecting');this.scheduleReconnect();
    };
  }

  sendHeartbeat() {
    const socket=this.socket;
    if(this.disposed||!this.diagnosticNetworkEnabled||!this.connected||socket?.readyState!==WebSocket.OPEN)return;
    const now=performance.now();
    // Probe the independent HTTPS status route when WebSocket replies go quiet.
    // This distinguishes a dead/isolated WS transport from a broader network or relay outage.
    if(this.lastPong&&now-this.lastPong>6000&&(!this.httpHealthLastCheckAt||now-this.httpHealthLastCheckAt>12000)){
      void this.probeHttpHealth();
    }
    // A busy 3D scene or a backgrounded tab can delay browser timers and
    // message handlers. Do not close a socket on the first stale-pong check:
    // send a fresh probe and give the relay one full timeout window to reply.
    if(this.heartbeatProbeAt){
      if(this.lastPong>this.heartbeatProbeAt){
        this.heartbeatProbeAt=0;
      }else if(now-this.heartbeatProbeAt>HEARTBEAT_TIMEOUT_MS){
        this.lastHeartbeatTimeoutAt=now;
        console.warn('[Grade Optimizer multiplayer] Heartbeat probe timed out; reconnecting',Math.round(now-this.heartbeatProbeAt)+' ms without pong');
        try{socket.close(4000,'Heartbeat probe timeout');}catch{}
        return;
      }
    }
    if(this.lastPong&&now-this.lastPong>HEARTBEAT_TIMEOUT_MS&&!this.heartbeatProbeAt){
      this.heartbeatProbeAt=now;
      this.heartbeatRecoveryCount++;
      console.warn('[Grade Optimizer multiplayer] Pong is stale; sending recovery probe before reconnecting',Math.round(now-this.lastPong)+' ms');
    }
    const echo=performance.now();
    this.lastPingSentAt=echo;
    try{socket.send(JSON.stringify({t:'ping',echo}));}
    catch(error){try{socket.close();}catch{}}
  }

  async probeHttpHealth() {
    if(this.httpHealthInFlight||!this.endpoint)return;
    this.httpHealthInFlight=true;
    const started=performance.now();
    this.httpHealthLastCheckAt=started;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),3500);
    try{
      const url=new URL(this.endpoint);
      url.protocol=url.protocol==='ws:'?'http:':'https:';
      url.pathname=url.pathname.toLowerCase().endsWith('/ws')?url.pathname.slice(0,-3)+'/status':'/status';
      url.search='';
      url.searchParams.set('clientId',this.clientId);
      const response=await fetch(url.toString(),{method:'GET',cache:'no-store',mode:'cors',signal:controller.signal});
      let payload=null;
      try{payload=await response.json();}catch{}
      this.httpHealthHttpStatus=response.status;
      this.httpHealthReachable=!!response.ok;
      this.httpHealthOnlinePlayers=Number.isFinite(payload?.online)?payload.online:null;
      this.httpHealthMaxPlayers=Number.isFinite(payload?.maxPlayers)?payload.maxPlayers:null;
      this.httpHealthClientFound=typeof payload?.clientFound==='boolean'?payload.clientFound:null;
      this.httpHealthServerSelf=payload?.self&&typeof payload.self==='object'?payload.self:null;
      this.httpHealthError=response.ok?'':('HTTP '+response.status);
    }catch(error){
      this.httpHealthHttpStatus=null;
      this.httpHealthReachable=false;
      this.httpHealthOnlinePlayers=null;
      this.httpHealthMaxPlayers=null;
      this.httpHealthClientFound=null;
      this.httpHealthServerSelf=null;
      this.httpHealthError=error?.name==='AbortError'?'timeout':(error?.message||String(error));
    }finally{
      clearTimeout(timeout);
      this.httpHealthLatencyMs=Math.round(performance.now()-started);
      this.httpHealthLastResultAt=performance.now();
      this.httpHealthInFlight=false;
      console.info('[Grade Optimizer multiplayer] HTTPS relay health probe', {
        reachable:this.httpHealthReachable,
        status:this.httpHealthHttpStatus,
        latencyMs:this.httpHealthLatencyMs,
        onlinePlayers:this.httpHealthOnlinePlayers,
        clientFound:this.httpHealthClientFound,
        serverSelf:this.httpHealthServerSelf,
        error:this.httpHealthError
      });
    }
  }

  resolveSlotWaiters(slot) {
    for(const resolve of [...this.slotWaiters]){
      this.slotWaiters.delete(resolve);
      resolve(Number.isInteger(slot)?slot:null);
    }
  }

  waitForSlot(timeoutMs=1600) {
    if(Number.isInteger(this.slot))return Promise.resolve(this.slot);
    if(!this.endpoint||this.disposed)return Promise.resolve(null);
    return new Promise(resolve=>{
      let settled=false;
      const finish=value=>{
        if(settled)return;
        settled=true;
        clearTimeout(timer);
        this.slotWaiters.delete(finish);
        resolve(Number.isInteger(value)?value:null);
      };
      const timer=setTimeout(()=>finish(null),Math.max(0,timeoutMs));
      this.slotWaiters.add(finish);
      if(Number.isInteger(this.slot))finish(this.slot);
    });
  }

  getSpawnSlot() {
    if(Number.isInteger(this.slot))return this.slot;
    let hash=2166136261;
    for(let i=0;i<this.clientId.length;i++){
      hash^=this.clientId.charCodeAt(i);
      hash=Math.imul(hash,16777619);
    }
    return (hash>>>0)%4;
  }

  scheduleReconnect() {
    if(this.disposed||!this.diagnosticNetworkEnabled||this.superseded||this.reconnectTimer)return;
    this.retries=Math.min(this.retries+1,8);
    const delay=this.full
      ?Math.min(FULL_RETRY_MAX_MS,FULL_RETRY_BASE_MS*2**Math.min(this.retries-1,2))
      :Math.min(10000,1200*2**(this.retries-1));
    this.reconnectTimer=setTimeout(()=>{this.reconnectTimer=null;this.connect();},delay);
  }

  onMessage(raw) {
    if(raw.length>16000)return;
    let msg;try{msg=JSON.parse(raw);}catch{return;}
    if(msg.t==='full'){
      this.full=true;this.connected=false;this.setStatus('full');
      try{this.socket?.close(1013,'Shared resort is full');}catch{}
      return;
    }
    if(msg.t==='slot'){
      this.slot=Number.isInteger(msg.slot)?msg.slot:null;
      this.resolveSlotWaiters(this.slot);
    }else if(msg.t==='welcome'){
      this.full=false;
      this.id=String(msg.id||'');this.slot=Number.isInteger(msg.slot)?msg.slot:null;this.connected=!!this.id;this.retries=0;this.lastPong=performance.now();this.lastPingSentAt=0;this.heartbeatProbeAt=0;
      if(this.markerSyncPending){
        this.markerSyncRevision=Math.max(this.markerSyncRevision,Number(msg.markerRevision)||0)+1;
        this.markerSyncSentRevision=0;
      }
      this.sessionSentBaseline=this.sentStates;this.sessionReceivedBaseline=this.receivedStates;this.sessionStartedAt=this.lastPong;
      this.serverAcceptedStates=0;this.serverRejectedStates=0;this.serverReceivedStates=0;this.serverLastStateAt=0;this.serverLastStateSeq=0;this.serverLastMessageAt=0;this.serverLastStateRejectReason='';this.serverDroppedBroadcasts=0;this.serverLastRecipientBufferedBytes=0;this.serverMaxRecipientBufferedBytes=0;
      this.resolveSlotWaiters(this.slot);
      const peers=Array.isArray(msg.players)?msg.players:[];
      const activeIds=new Set(peers.map(peer=>String(peer?.id||'')).filter(Boolean));
      for(const peerId of [...this.names.keys()])if(!activeIds.has(peerId))this.remove(peerId);
      for(const timer of this.leaveTimers.values())clearTimeout(timer);
      this.leaveTimers.clear();
      for(const peer of peers)this.upsert(peer);
      const markers=Array.isArray(msg.markers)?msg.markers:[];
      this.applyMarkerSnapshot(markers,this.id,msg.markerRevision);
      if(this.markerSyncPending)this.flushMarkerSync();
      const measurements=Array.isArray(msg.measurements)?msg.measurements:[];
      const measurementOwners=new Set(measurements.map(item=>String(item?.ownerId||'')).filter(Boolean));
      for(const ownerId of [...this.measurements.keys()])if(!measurementOwners.has(ownerId))this.removeMeasurement(ownerId);
      for(const measurement of measurements)this.upsertMeasurement(measurement);
      const ownMeasurement=measurements.find(item=>String(item?.ownerId||'')===this.id)||null;
      const serverMeasurementRevision=Number(msg.measurementRevision)||0;
      if(this.measurementClearPending||(this.measurementPending&&this.ownedMeasurement&&
        (!ownMeasurement||ownMeasurement.id!==this.ownedMeasurement.id||
        JSON.stringify(ownMeasurement.points)!==JSON.stringify(this.ownedMeasurement.points)))){
        this.measurementRevision=Math.max(this.measurementRevision,serverMeasurementRevision)+1;
        this.measurementSentRevision=0;
      }
      if(ownMeasurement){
        if(this.ownedMeasurement&&this.ownedMeasurement.id===ownMeasurement.id&&JSON.stringify(this.ownedMeasurement.points)===JSON.stringify(ownMeasurement.points)){this.measurementPending=false;this.measurementClearPending=false;}
        else if(!this.ownedMeasurement&&!this.measurementClearPending)this.ownedMeasurement={id:ownMeasurement.id,points:ownMeasurement.points.map(point=>point.slice())};
        this.measurementRevision=Math.max(this.measurementRevision,Number(ownMeasurement.revision)||0);
      }else if(this.ownedMeasurement&&!this.measurementClearPending){this.measurementPending=true;this.measurementRevision=Math.max(this.measurementRevision,serverMeasurementRevision)+1;this.measurementSentRevision=0;}
      if(this.measurementPending||this.measurementClearPending)this.flushMeasurementSync();
      this.setStatus(this.connected?'connected':'error');
    }else if(msg.t==='join'){
      if(msg.player?.id){
        const id=String(msg.player.id);this.cancelPendingRemoval(id);this.names.set(id,String(msg.player.name||'Лыжник'));
        this.lastSeen.set(id,performance.now());
      }
      this.setStatus('connected');
    }else if(msg.t==='state'){
      this.receivedStates++;this.lastStateAt=performance.now();
      this.upsert(msg.player,msg.seq);this.setStatus('connected');
    }else if(msg.t==='pong'){
      this.lastPong=performance.now();this.heartbeatProbeAt=0;
      if(Number.isFinite(msg.echo))this.rttMs=Math.max(0,this.lastPong-msg.echo);
      if(Number.isFinite(msg.droppedBroadcasts))this.serverDroppedBroadcasts=msg.droppedBroadcasts;
      if(Number.isFinite(msg.lastRecipientBufferedBytes))this.serverLastRecipientBufferedBytes=msg.lastRecipientBufferedBytes;
      if(Number.isFinite(msg.maxRecipientBufferedBytes))this.serverMaxRecipientBufferedBytes=msg.maxRecipientBufferedBytes;
      if(Number.isFinite(msg.acceptedStates)){this.serverAcceptedStates=msg.acceptedStates;this.lastStateAckAt=this.lastPong;}
      if(Number.isFinite(msg.rejectedStates))this.serverRejectedStates=msg.rejectedStates;
      if(Number.isFinite(msg.lastStateAt))this.serverLastStateAt=msg.lastStateAt;
      if(Number.isFinite(msg.lastStateSeq))this.serverLastStateSeq=msg.lastStateSeq;
      if(Number.isFinite(msg.stateMessagesReceived))this.serverReceivedStates=msg.stateMessagesReceived;
      if(Number.isFinite(msg.lastMessageAt))this.serverLastMessageAt=msg.lastMessageAt;
      if(typeof msg.lastStateRejectReason==='string')this.serverLastStateRejectReason=msg.lastStateRejectReason;
      if(Number.isFinite(msg.peerCount))this.serverPeerCount=msg.peerCount;
      if(Number.isFinite(msg.broadcastPeers))this.serverBroadcastPeers=msg.broadcastPeers;
      if(Number.isFinite(msg.broadcastAttempts))this.serverBroadcastAttempts=msg.broadcastAttempts;
    }else if(msg.t==='marker'){
      this.upsertMarker(msg.marker);
    }else if(msg.t==='marker-remove'){
      this.applyMarkerRemoval(msg);
    }else if(msg.t==='marker-snapshot'){
      this.applyMarkerSnapshot(msg.markers,msg.ackOwnerId,msg.revision);
    }else if(msg.t==='measure'){
      this.upsertMeasurement(msg.measurement);
    }else if(msg.t==='measure-ack'){
      if(String(msg.ownerId||'')===this.id){
        const revision=Number(msg.revision)||0;
        if(revision>=this.measurementRevision){this.measurementRevision=revision;this.measurementPending=false;this.measurementClearPending=false;this.measurementClearId='';}
        else this.flushMeasurementSync();
      }
    }else if(msg.t==='measure-remove'){
      this.removeMeasurement(msg.ownerId,msg.id);
    }else if(msg.t==='presence'){
      const id=String(msg.id||'');
      if(id&&id!==this.id){
        const now=performance.now();
        this.names.set(id,String(msg.name||this.names.get(id)||'Лыжник').slice(0,20));
        this.lastSeen.set(id,now);
        const peer=this.players.get(id);if(peer)peer.lastSeen=now;
      }
      this.setStatus('connected');
    }else if(msg.t==='leave'){
      this.scheduleRemoval(String(msg.id||''));this.setStatus('connected');
    }
  }

  finiteArray(value,length) {
    if(!Array.isArray(value)||value.length!==length)return null;
    const result=value.map(Number);return result.every(Number.isFinite)?result:null;
  }

  upsert(peer,sequence=0) {
    if(!peer?.id)return;
    const id=String(peer.id);if(id===this.id)return;
    this.cancelPendingRemoval(id);
    const name=String(peer.name||this.names.get(id)||'Лыжник').slice(0,20);
    this.names.set(id,name);this.lastSeen.set(id,performance.now());
    const state=peer.state;
    if(!state||!['overview','skier','drone'].includes(state.mode))return;
    let remote=this.players.get(id);
    const p=this.finiteArray(state.p,3),q=this.finiteArray(state.q,4),v=this.finiteArray(state.v,3);
    if(!p||!q||!v)return;
    if(!remote){remote=this.createPeer(id,name);this.players.set(id,remote);}
    const packetSequence=Number.isInteger(sequence)?sequence:0;
    if(packetSequence>0&&packetSequence<=remote.lastSequence)return;
    if(packetSequence>0)remote.lastSequence=packetSequence;
    remote.mode=state.mode;remote.name=name;
    remote.targetPosition.fromArray(p);remote.targetQuaternion.fromArray(q).normalize();remote.velocity.fromArray(v);
    remote.targetPose=state.mode==='skier'&&Array.isArray(state.pose)&&state.pose.length===this.poseNodeNames.length*JOINTS_PER_NODE&&
      state.pose.every(value=>Number.isFinite(Number(value)))?state.pose.map(Number):[];
    if(state.mode!=='skier')remote.poseCurrent=[];
    else if(!remote.poseCurrent.length)remote.poseCurrent=remote.targetPose.slice();
    remote.lastSeen=performance.now();remote.lastStateAt=remote.lastSeen;
    if(!remote.initialized){
      remote.group.position.copy(remote.targetPosition);remote.group.quaternion.copy(remote.targetQuaternion);
      remote.initialized=true;
    }
  }

  createPeer(id,name) {
    const group=new THREE.Group();group.name='GO_RemotePlayer_'+id;group.visible=this.diagnosticVisualsEnabled;
    const skier=new THREE.Group();skier.name='GO_RemoteSkier';
    const templates=this.templateProvider()||{};
    const avatar=cloneModel(templates.skierAvatar),skis=cloneModel(templates.skiRig);
    avatar.root.name='GO_RemoteSkierAvatar';skis.root.name='GO_RemoteSkis';skier.add(avatar.root,skis.root);
    const drone=makeDrone(),view=makeOverviewCamera(),beacon=makeDroneObserverBeacon(),label=makeNameLabel(name);
    group.add(skier,drone.root,view.root,beacon.root,label.sprite);this.scene.add(group);
    const joints=this.poseNodeNames.map(nodeName=>avatar.root.getObjectByName(nodeName));
    return {
      id,name,group,skier,drone:drone.root,view:view.root,beacon:beacon.root,rotors:drone.rotors,
      disposeDrone:drone.dispose,disposeView:view.dispose,disposeBeacon:beacon.dispose,
      disposeAvatar:avatar.dispose,disposeSkis:skis.dispose,label,joints,
      targetPosition:new THREE.Vector3(),targetQuaternion:new THREE.Quaternion(),velocity:new THREE.Vector3(),
      targetPose:[],poseCurrent:[],mode:'overview',initialized:false,lastSeen:performance.now(),lastStateAt:performance.now(),rotorTime:0,lastSequence:0
    };
  }

  cancelPendingRemoval(id) {
    const timer=this.leaveTimers.get(id);
    if(timer){clearTimeout(timer);this.leaveTimers.delete(id);}
  }

  scheduleRemoval(id) {
    if(!id||id===this.id)return;
    this.cancelPendingRemoval(id);
    const timer=setTimeout(()=>{
      this.leaveTimers.delete(id);
      this.remove(id);
      this.setStatus(this.connected?'connected':(this.endpoint?'reconnecting':'disabled'));
    },LEAVE_GRACE_MS);
    this.leaveTimers.set(id,timer);
  }

  remove(id) {
    this.cancelPendingRemoval(id);
    this.removeMeasurement(id);
    const peer=this.players.get(id);
    if(peer){
      this.scene.remove(peer.group);peer.label.dispose();peer.disposeDrone();peer.disposeView();peer.disposeBeacon();
      peer.disposeAvatar();peer.disposeSkis();this.players.delete(id);
    }
    this.names.delete(id);this.lastSeen.delete(id);
  }

  upsertMarker(marker) {
    if(!marker||typeof marker!=='object'||!marker.id)return false;
    const id=String(marker.id).slice(0,64),p=this.finiteArray(marker.p,3);
    if(!p||p.some(v=>Math.abs(v)>50000))return false;
    const owner=String(marker.owner||'Лыжник').slice(0,20),ownerId=String(marker.ownerId||'');
    const number=Math.max(1,Math.min(10,Math.floor(Number(marker.number)||1))),createdAt=Number(marker.createdAt)||Date.now();
    const existing=this.markers.get(id);
    if(existing){existing.group.position.fromArray(p);existing.owner=owner;existing.ownerId=ownerId;existing.number=number;existing.createdAt=createdAt;existing.setNumber?.(number);return true;}
    const visual=makeFlagMarker(number);visual.root.position.fromArray(p);visual.root.userData.gradeOptimizerSharedMarkerId=id;visual.root.visible=this.diagnosticsMode!=='C';this.scene.add(visual.root);
    this.markers.set(id,{group:visual.root,dispose:visual.dispose,setNumber:visual.setNumber,owner,ownerId,number,createdAt});
    while(this.markers.size>MAX_VISIBLE_MARKERS)this.removeMarker(this.markers.keys().next().value);
    return true;
  }
  applyMarkerSnapshot(inputMarkers,ackOwnerId='',revision=null){
    const markers=Array.isArray(inputMarkers)?inputMarkers:[];
    const ids=new Set(markers.map(m=>String(m?.id||'')).filter(Boolean));
    for(const id of [...this.markers.keys()])if(!ids.has(id))this.removeMarker(id);
    for(const marker of markers)this.upsertMarker(marker);
    const own=markers.filter(m=>String(m?.ownerId||'')===this.id);
    if(String(ackOwnerId||'')===this.id&&this.markerSyncSentRevision>0&&Number.isFinite(Number(revision))&&Number(revision)>=this.markerSyncSentRevision){
      this.markerSyncPending=false;this.pendingMarkerChanges.clear();this.markerSyncRevision=Math.max(this.markerSyncRevision,Number(revision));
    }
    if(!this.markerSyncPending){
      this.ownedMarkers.clear();
      for(const m of own){const p=this.finiteArray(m.p,3);if(p)this.ownedMarkers.set(String(m.id),{id:String(m.id),p,createdAt:Number(m.createdAt)||Date.now(),number:Number(m.number)||1});}
      this.markerSyncRevision=Math.max(this.markerSyncRevision,Number(revision)||0);
    }else{
      this.ownedMarkers.clear();
      for(const m of own){const p=this.finiteArray(m.p,3);if(p)this.ownedMarkers.set(String(m.id),{id:String(m.id),p,createdAt:Number(m.createdAt)||Date.now()});}
      for(const [id,change] of this.pendingMarkerChanges){if(change)this.ownedMarkers.set(id,{...change,p:change.p.slice()});else this.ownedMarkers.delete(id);}
    }
    this.renumberOwnedMarkersLocally();this.onMarkersChanged?.();
  }
  renumberOwnedMarkersLocally(){
    const ordered=[...this.ownedMarkers.values()].sort((a,b)=>(Number(a.createdAt)||0)-(Number(b.createdAt)||0));
    ordered.forEach((m,index)=>{m.number=index+1;this.markers.get(m.id)?.setNumber?.(m.number);});
  }
  applyMarkerRemoval(packet){
    const id=String(packet?.id||'');if(!id)return;
    const ownerId=String(packet?.ownerId||'');
    if(ownerId===this.id||ownerId===this.clientId){this.ownedMarkers.delete(id);this.pendingMarkerChanges.delete(id);this.renumberOwnedMarkersLocally();this.onMarkersChanged?.();}
    this.removeMarker(id);
  }
  removeOwnedMarker(id){
    const key=String(id||'');if(!this.ownedMarkers.has(key))return false;
    this.ownedMarkers.delete(key);this.pendingMarkerChanges.set(key,null);this.markerSyncRevision++;this.markerSyncPending=true;
    this.removeMarker(key);this.renumberOwnedMarkersLocally();this.flushMarkerSync();this.onMarkersChanged?.();return true;
  }
  clearOwnedMarkers(){
    const ids=new Set(this.ownedMarkers.keys());
    for(const [id,m] of this.markers)if(m.ownerId===this.id||m.ownerId===this.clientId)ids.add(id);
    if(!ids.size)return false;
    for(const id of ids){this.pendingMarkerChanges.set(id,null);this.removeMarker(id);}
    this.ownedMarkers.clear();this.markerSyncRevision++;this.markerSyncPending=true;this.flushMarkerSync();this.onMarkersChanged?.();return true;
  }
  flushMarkerSync(){
    const socket=this.socket;if(!this.markerSyncPending||!this.connected||socket?.readyState!==WebSocket.OPEN)return false;
    const markers=[...this.ownedMarkers.values()].sort((a,b)=>(Number(a.createdAt)||0)-(Number(b.createdAt)||0)).map(m=>({id:m.id,p:m.p,createdAt:m.createdAt}));
    const revision=this.markerSyncRevision;
    try{socket.send(JSON.stringify({t:'marker-sync',revision,markers}));this.markerSyncSentRevision=revision;return true;}
    catch(error){this.lastSendError=error?.message||String(error);try{socket.close();}catch{}return false;}
  }
  removeMarker(id){const marker=this.markers.get(String(id));if(!marker)return;this.scene.remove(marker.group);marker.dispose();this.markers.delete(String(id));}
  clearMarkers(){for(const id of [...this.markers.keys()])this.removeMarker(id);}

  upsertMeasurement(measurement) {
    if(!measurement||typeof measurement!=='object')return false;
    const id=String(measurement.id||'');
    const ownerId=String(measurement.ownerId||'');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||
       !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)||
       ownerId===this.id||!Array.isArray(measurement.points)||![1,2].includes(measurement.points.length))return false;
    const points=measurement.points.map(point=>this.finiteArray(point,3));
    if(points.some(point=>!point||point.some(value=>Math.abs(value)>50000)))return false;
    const existing=this.measurements.get(ownerId);
    if(existing&&existing.id===id&&existing.points.length===points.length&&
       existing.points.every((point,index)=>point.every((value,axis)=>Math.abs(value-points[index][axis])<0.001)))return true;
    this.removeMeasurement(ownerId);
    const data={id,ownerId,owner:String(measurement.owner||'Лыжник').slice(0,20),points};
    const visual=makeSharedMeasurementVisual(data);
    visual.root.visible=this.diagnosticsMode!=='C';
    this.scene.add(visual.root);
    this.measurements.set(ownerId,{...data,group:visual.root,dispose:visual.dispose});
    return true;
  }

  removeMeasurement(ownerId,id) {
    const key=String(ownerId||'');
    const measurement=this.measurements.get(key);
    if(!measurement||(id&&measurement.id!==String(id)))return;
    this.scene.remove(measurement.group);
    measurement.dispose();
    this.measurements.delete(key);
  }

  publishMeasurement(points,id){
    if(!Array.isArray(points)||![1,2].includes(points.length))return false;
    const normalized=points.map(point=>this.finiteArray(point?.isVector3?point.toArray():point,3));
    if(normalized.some(point=>!point||point.some(v=>Math.abs(v)>50000)))return false;
    const measureId=String(id||'');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(measureId))return false;
    this.ownedMeasurement={id:measureId,points:normalized.map(p=>p.slice())};this.measurementClearPending=false;this.measurementClearId='';
    this.measurementRevision++;this.measurementPending=true;return this.flushMeasurementSync();
  }
  clearMeasurement(id){
    this.ownedMeasurement=null;this.measurementClearPending=true;this.measurementClearId=String(id||'');
    this.measurementRevision++;this.measurementPending=true;return this.flushMeasurementSync();
  }
  flushMeasurementSync(){
    const socket=this.socket;if(!this.measurementPending||!this.connected||socket?.readyState!==WebSocket.OPEN)return false;
    const revision=this.measurementRevision;
    const packet=this.measurementClearPending?{t:'measure-clear',id:this.measurementClearId,revision}:
      this.ownedMeasurement?{t:'measure',measurement:{...this.ownedMeasurement,points:this.ownedMeasurement.points.map(p=>p.slice())},revision}:null;
    if(!packet)return false;
    try{socket.send(JSON.stringify(packet));return true;}catch(error){this.lastSendError=error?.message||String(error);return false;}
  }

  addMarker(position){
    const p=this.finiteArray(position?.isVector3?position.toArray():position,3);if(!p||p.some(v=>Math.abs(v)>50000))return false;
    const marker={id:crypto.randomUUID().toLowerCase(),p,createdAt:Date.now()};
    this.ownedMarkers.set(marker.id,marker);this.pendingMarkerChanges.set(marker.id,marker);
    while(this.ownedMarkers.size>10){
      const oldest=[...this.ownedMarkers.values()].sort((a,b)=>(a.createdAt||0)-(b.createdAt||0))[0];if(!oldest)break;
      this.ownedMarkers.delete(oldest.id);this.pendingMarkerChanges.set(oldest.id,null);this.removeMarker(oldest.id);
    }
    this.markerSyncRevision++;this.markerSyncPending=true;this.renumberOwnedMarkersLocally();
    this.upsertMarker({...marker,owner:this.name,ownerId:this.id||this.clientId,number:this.ownedMarkers.size});
    this.flushMarkerSync();this.onMarkersChanged?.();return true;
  }

  clearPlayers() {
    for(const timer of this.leaveTimers.values())clearTimeout(timer);
    this.leaveTimers.clear();
    for(const id of [...this.players.keys()])this.remove(id);
    this.names.clear();this.lastSeen.clear();
    this.clearMarkers();this.ownedMarkers.clear();this.markerSyncPending=false;
    for(const ownerId of [...this.measurements.keys()])this.removeMeasurement(ownerId);
  }

  setStatus(state) {
    if(!this.statusElement)return;
    this.statusElement.dataset.state=state;
    const count=this.names.size+(this.connected?1:0);
    let label='Сервер не настроен';
    if(state==='connecting')label='Подключение к склону…';
    else if(state==='reconnecting')label='Восстанавливаем связь…';
    else if(state==='connected')label=count>1?'Онлайн · '+count+' участника':'Онлайн · ожидаем клиента';
    else if(state==='full')label='Сервер занят';
    else if(state==='replaced')label='Подключение заменено другой вкладкой';
    else if(state==='diagnostic-paused')label='Диагностика · мультиплеер выключен';
    else if(state==='error')label='Ошибка подключения';
    if(label!==this.lastStatus&&this.statusTextElement){
      this.statusTextElement.textContent=label;this.lastStatus=label;
    }
  }

  publish(state) {
    if(!this.diagnosticNetworkEnabled||!this.connected||this.socket?.readyState!==WebSocket.OPEN||!state)return;
    const now=performance.now();if(now-this.lastSent<SEND_INTERVAL_MS)return;
    this.lastBufferedAmount=Number(this.socket.bufferedAmount)||0;
    if(this.lastBufferedAmount>MAX_OUTGOING_BUFFERED_BYTES){this.droppedQueuedStates++;return;}
    this.lastSent=now;
    const seq=++this.stateSequence;
    try{
      const packet=JSON.stringify({t:'state',seq,state:compactMultiplayerState(state)});
      this.lastPayloadChars=packet.length;
      this.socket.send(packet);this.sentStates++;this.lastSendError='';
    }catch(error){
      this.lastSendError=error?.message||String(error);
      try{this.socket.close();}catch{}
    }
  }

  update(dt,localMode='overview') {
    if(!this.diagnosticVisualsEnabled)return;
    const now=performance.now();
    const droneObserver=localMode==='drone';
    for(const [id,time] of this.lastSeen)if(now-time>STALE_PEER_MS)this.remove(id);
    for(const [id,peer] of this.players){
      if(now-peer.lastSeen>STALE_PEER_MS){this.remove(id);continue;}
      // Every remote participant keeps the representation selected by their own mode,
      // independently of the local viewer's mode (overview, skier, or drone).
      const remoteMode=['overview','skier','drone'].includes(peer.mode)?peer.mode:'overview';
      peer.group.visible=true;
      peer.skier.visible=remoteMode==='skier';
      peer.drone.visible=remoteMode==='drone';
      peer.view.visible=remoteMode==='overview';
      // In drone view, add an elevated locator only for participants whose avatar is a camera.
      peer.beacon.visible=droneObserver&&remoteMode==='overview';
      if(peer.beacon.visible)peer.beacon.quaternion.copy(peer.group.quaternion).invert();
      peer.label.sprite.position.y=remoteMode==='drone'?1.35:(remoteMode==='overview'?1.85:2.25);
      const blend=1-Math.exp(-Math.max(0,dt)*20);
      const predictionAge=Math.min(0.12,Math.max(0,(now-(peer.lastStateAt||now))/1000));
      const prediction=peer.targetPosition.clone().addScaledVector(peer.velocity,predictionAge);
      if(peer.group.position.distanceToSquared(prediction)>1600)peer.group.position.copy(prediction);
      else peer.group.position.lerp(prediction,blend);
      peer.group.quaternion.slerp(peer.targetQuaternion,blend);
      if(peer.mode==='skier'&&peer.targetPose.length){
        for(let i=0;i<peer.joints.length;i++){
          const node=peer.joints[i];if(!node)continue;
          const offset=i*JOINTS_PER_NODE;
          for(let axis=0;axis<JOINTS_PER_NODE;axis++){
            peer.poseCurrent[offset+axis]+=(peer.targetPose[offset+axis]-peer.poseCurrent[offset+axis])*blend;
          }
          node.position.set(peer.poseCurrent[offset],peer.poseCurrent[offset+1],peer.poseCurrent[offset+2]);
          node.rotation.set(peer.poseCurrent[offset+3],peer.poseCurrent[offset+4],peer.poseCurrent[offset+5]);
        }
      }
      if(peer.mode==='drone'){
        peer.rotorTime+=Math.max(0,dt)*34;
        peer.rotors.forEach((rotor,index)=>{rotor.rotation.y=peer.rotorTime*(index%2?-1:1);});
      }
    }
    this.setStatus(this.connected?'connected':(this.endpoint?'reconnecting':'disabled'));
  }

  diagnostics(){
    const now=performance.now();
    return{
      configured:!!this.endpoint,diagnosticsMode:this.diagnosticsMode,visualUpdatesEnabled:this.diagnosticVisualsEnabled,networkEnabled:this.diagnosticNetworkEnabled,connected:this.connected,full:this.full,retries:this.retries,reconnectScheduled:!!this.reconnectTimer,
      id:this.id,clientId:this.clientId,slot:this.slot,players:this.names.size,
      visibleOverviewCameras:[...this.players.values()].filter(peer=>peer.mode==='overview').length,
      visibleDroneBeacons:[...this.players.values()].filter(peer=>peer.beacon.visible).length,
      activeMeasurements:this.measurements.size,
      remoteModeCounts:{overview:[...this.players.values()].filter(peer=>peer.mode==='overview'&&peer.view.visible).length,
        skier:[...this.players.values()].filter(peer=>peer.mode==='skier'&&peer.skier.visible).length,
        drone:[...this.players.values()].filter(peer=>peer.mode==='drone'&&peer.drone.visible).length},
      sharedFlags:this.markers.size,
      remotePlayers:[...this.players.values()].map(peer=>({id:peer.id,name:peer.name,mode:peer.mode,lastStateAgeMs:Math.round(now-peer.lastStateAt)})),
      sentStates:this.sentStates,receivedStates:this.receivedStates,
      sessionAgeMs:this.sessionStartedAt?Math.round(now-this.sessionStartedAt):null,
      sessionSentStates:this.sentStates-this.sessionSentBaseline,sessionReceivedStates:this.receivedStates-this.sessionReceivedBaseline,
      lastStateAt:this.lastStateAt,lastStateAgeMs:this.lastStateAt?Math.round(now-this.lastStateAt):null,
      lastPong:this.lastPong,lastPongAgeMs:this.lastPong?Math.round(now-this.lastPong):null,
      lastPingSentAt:this.lastPingSentAt,lastPingAgeMs:this.lastPingSentAt?Math.round(now-this.lastPingSentAt):null,
      lastSocketMessageAt:this.lastSocketMessageAt,lastSocketMessageAgeMs:this.lastSocketMessageAt?Math.round(now-this.lastSocketMessageAt):null,
      socketReadyState:this.socket?.readyState??null,
      heartbeatIntervalMs:HEARTBEAT_INTERVAL_MS,heartbeatTimeoutMs:HEARTBEAT_TIMEOUT_MS,heartbeatProbeAgeMs:this.heartbeatProbeAt?Math.round(now-this.heartbeatProbeAt):null,heartbeatRecoveryCount:this.heartbeatRecoveryCount,
      httpHealthInFlight:this.httpHealthInFlight,httpHealthAgeMs:this.httpHealthLastResultAt?Math.round(now-this.httpHealthLastResultAt):null,httpHealthLatencyMs:this.httpHealthLatencyMs,httpHealthHttpStatus:this.httpHealthHttpStatus,httpHealthReachable:this.httpHealthReachable,httpHealthOnlinePlayers:this.httpHealthOnlinePlayers,httpHealthMaxPlayers:this.httpHealthMaxPlayers,httpHealthClientFound:this.httpHealthClientFound,httpHealthServerSelf:this.httpHealthServerSelf,httpHealthError:this.httpHealthError,
      lastHeartbeatTimeoutAt:this.lastHeartbeatTimeoutAt||null,rttMs:this.rttMs,lastBufferedAmount:this.lastBufferedAmount,droppedQueuedStates:this.droppedQueuedStates,serverDroppedBroadcasts:this.serverDroppedBroadcasts,
      serverAcceptedStates:this.serverAcceptedStates,serverRejectedStates:this.serverRejectedStates,serverReceivedStates:this.serverReceivedStates,
      serverLastStateAt:this.serverLastStateAt,serverLastStateSeq:this.serverLastStateSeq,
      serverLastMessageAt:this.serverLastMessageAt,serverLastStateRejectReason:this.serverLastStateRejectReason,
      serverLastStateAgeMs:this.serverLastStateAt?Math.max(0,Date.now()-this.serverLastStateAt):null,
      serverPeerCount:this.serverPeerCount,serverBroadcastPeers:this.serverBroadcastPeers,serverBroadcastAttempts:this.serverBroadcastAttempts,
      serverLastRecipientBufferedBytes:this.serverLastRecipientBufferedBytes,serverMaxRecipientBufferedBytes:this.serverMaxRecipientBufferedBytes,
      lastStateAckAt:this.lastStateAckAt,lastStateAckAgeMs:this.lastStateAckAt?Math.round(now-this.lastStateAckAt):null,
      stateSequence:this.stateSequence,lastPayloadChars:this.lastPayloadChars,lastSendError:this.lastSendError,
      sendIntervalMs:SEND_INTERVAL_MS,heartbeatIntervalMs:HEARTBEAT_INTERVAL_MS,maxQueuedStateBytes:MAX_OUTGOING_BUFFERED_BYTES,markerSyncRevision:this.markerSyncRevision,markerSyncPending:this.markerSyncPending,measurementPending:this.measurementPending,
      endpoint:this.endpoint,lastClose:this.lastClose
    };
  }

  dispose() {
    if(this.disposed)return;
    const outgoing=this.socket;
    if(outgoing?.readyState===WebSocket.OPEN){
      try{outgoing.send(JSON.stringify({t:'marker-clear',revision:++this.markerSyncRevision}));}catch(error){this.lastSendError=error?.message||String(error);}
      try{outgoing.send(JSON.stringify({t:'measure-clear',id:this.ownedMeasurement?.id||'',revision:++this.measurementRevision}));}catch(error){this.lastSendError=error?.message||String(error);}
    }
    this.disposed=true;
    if(this.reconnectTimer)clearTimeout(this.reconnectTimer);
    if(this.heartbeatTimer)clearInterval(this.heartbeatTimer);
    this.resolveSlotWaiters(null);
    this.reconnectTimer=null;this.heartbeatTimer=null;
    const socket=this.socket;this.socket=null;this.connected=false;this.slot=null;
    if(socket){socket.onclose=null;socket.onmessage=null;try{socket.close(1000,'page leaving');}catch{}}
    this.clearPlayers();
  }
}
