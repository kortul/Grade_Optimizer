// Fabricated S1 messages for the proposed G protocol only. No project data.
const mesh = '{"simulation":true,"schema":"g-mesh/0.1","role":"analytical","group":"G","up":"Y","handedness":"right","assetId":"mock-sheet","objectId":"mock-G","geometryRevision":"g1","frameId":"mock-local","metersPerUnit":1,"vertices":[[0,0,0],[20,0,0],[0,0,20]],"triangles":[[0,1,2]],"runIds":["mock-G4","mock-G3"]}';
export function demo(mode='full') {
  // Fixed test expectations, never derive these from a reply. No trust channel here.
  const selection = {
    simulation:true,schema:'g-selection/0.1', runId:'mock-G4', control:[0,1],
    assetId:'mock-sheet', objectId:'mock-G', geometryRevision:'g1', frameId:'mock-local',
    metersPerUnit:1, publicationId:'mock-1', stageId:'S1', designId:'demo', alternativeId:'A',
    gradingId:'none', baselineId:'terrain', referenceRevision:'r1', calculationRevision:'c1',
    scope:'fill', domainM2:200, draft:false, fixture:false,
    assetSha256:'314acb1b7000ac171120b771f2189ff5eb5bbbea5e24c26a8d57421b0da500cb'
  };
  const expected = {revision:'p1', widths:[[0,42],[20,36],[40,28],[60,33],[80,41]],
    exclusions:[{id:'void',from:60,to:65}], owners:[['solo','mock-G4'],['junction','mock-G3']]};
  const link = {
    assetId:'mock-sheet',objectId:'mock-G',geometryRevision:'g1',frameId:'mock-local',
    metersPerUnit:1,publicationId:'mock-1',stageId:'S1',designId:'demo',alternativeId:'A',
    gradingId:'none',baselineId:'terrain',referenceRevision:'r1',calculationRevision:'c1',
    scope:'fill',domainM2:200,draft:false,fixture:false,
    assetSha256:'314acb1b7000ac171120b771f2189ff5eb5bbbea5e24c26a8d57421b0da500cb'
  };
  const fill = {...link,simulation:true,sharedParts:[{id:"junction",owner:"mock-G3"}],schema:'g-fill/0.1',unit:'m³',date:'2026-12-30',
    coverage:1,coveredM2:200,value:12,warnings:['Привязка не подтверждена']};
  const passport = {...link,schema:'g-passport/0.1',simulation:true,runId:'mock-G4',revision:'p1',
    units:['m','m²','m³','°','%'],terrain:'S1',difficulty:'Синяя',drop:12,plan:80,surface:81.04,
    area:2670,exclusions:[{id:'void',from:60,to:65}],
    parts:[{id:'solo',owner:'mock-G4',fill:0},{id:'junction',owner:'mock-G3',fill:12}],
    warnings:['Заужение сохранено'],stations:[
      [0,32,42,5.71,10],[20,30,36,8.53,15],[40,27,28,14.04,25],
      [60,22,33,5.71,10],[80,20,41,5.71,10]
    ].map(([s,y,width,degrees,percent])=>({
      s,axis:[0,y,s],left:[-14,y,s],right:[width-14,y,s],width,degrees,percent,
      section:[[-14,y],[0,y],[width-14,y]]
    }))};
  if(mode==='missing') delete passport.parts[0].fill;
  if(mode==='partial') Object.assign(fill,{coverage:0.9,coveredM2:180});
  if(mode==='stale') passport.geometryRevision='g0';
  return {bytes:new TextEncoder().encode(mesh).buffer,selection,fill,distance:20,expected,passport};
}
