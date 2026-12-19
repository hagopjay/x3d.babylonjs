import type { SampleScene } from './types';

function buildGaussianPavilionXml(): string {
  const pos: string[] = [];
  const scl: string[] = [];
  const ori: string[] = [];
  const opa: string[] = [];
  const sh0: string[] = [];
  const SH_C0 = 0.28209479177387814;
  const push = (
    x: number, y: number, z: number,
    sx: number, sy: number, sz: number,
    qx: number, qy: number, qz: number, qw: number,
    op: number, r: number, g: number, b: number,
  ) => {
    pos.push(`${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`);
    scl.push(`${sx.toFixed(4)} ${sy.toFixed(4)} ${sz.toFixed(4)}`);
    ori.push(`${qx.toFixed(4)} ${qy.toFixed(4)} ${qz.toFixed(4)} ${qw.toFixed(4)}`);
    opa.push(op.toFixed(3));
    sh0.push(`${((r - 0.5) / SH_C0).toFixed(4)} ${((g - 0.5) / SH_C0).toFixed(4)} ${((b - 0.5) / SH_C0).toFixed(4)}`);
  };

  // 1. Terrazzo luminous floor disk (540 flat anisotropic splats)
  for (let i = 0; i < 540; i++) {
    const a = i * 2.3999632;
    const rad = Math.sqrt((i + 0.5) / 540) * 4.4;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const ring = 0.5 + 0.5 * Math.cos(rad * 3.1);
    push(x, -0.02, z, 0.14, 0.015, 0.14, 0, 0, 0, 1, 0.9, 0.08 + 0.14 * ring, 0.18 + 0.28 * ring, 0.32 + 0.42 * ring);
  }
  // 2. Eight colonnade pillars with twisted quaternion orientations (8 * 72 = 576 splats)
  for (let p = 0; p < 8; p++) {
    const theta = (p / 8) * Math.PI * 2;
    const cx = Math.cos(theta) * 3.15, cz = Math.sin(theta) * 3.15;
    for (let k = 0; k < 72; k++) {
      const t = k / 71;
      const y = t * 3.2;
      const phi = t * Math.PI * 4 + theta;
      const rOff = 0.17;
      const x = cx + Math.cos(phi) * rOff, z = cz + Math.sin(phi) * rOff;
      const ha = phi * 0.5;
      push(
        x, y, z, 0.055, 0.095, 0.04,
        0, Math.sin(ha), 0, Math.cos(ha),
        0.95,
        0.25 + 0.65 * Math.sin(theta + t * 2) * 0.5 + 0.2,
        0.48 + 0.45 * (1 - t),
        0.92 - 0.35 * t,
      );
    }
  }
  // 3. Arched sky crown ribs (240 splats)
  for (let p = 0; p < 4; p++) {
    const th = (p / 4) * Math.PI;
    for (let k = 0; k <= 60; k++) {
      const u = (k / 60) * Math.PI;
      const r = 3.15 * Math.cos(u);
      const y = 3.2 + Math.sin(u) * 1.45;
      push(Math.cos(th) * r, y, Math.sin(th) * r, 0.075, 0.075, 0.075, 0, 0, 0, 1, 0.9, 0.98, 0.72 - 0.25 * Math.sin(u), 0.34);
    }
  }
  // 4. Floating radiant core sphere (320 Fibonacci splats)
  for (let i = 0; i < 320; i++) {
    const y = 1 - (i / 319) * 2;
    const rr = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.3999632;
    const rSphere = 0.85;
    push(
      Math.cos(phi) * rr * rSphere, 1.55 + y * rSphere, Math.sin(phi) * rr * rSphere,
      0.07, 0.07, 0.035,
      0, Math.sin(phi * 0.5), 0, Math.cos(phi * 0.5),
      0.95,
      0.22 + 0.75 * (0.5 + 0.5 * y),
      0.86 - 0.25 * Math.abs(y),
      0.98,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Immersive" version="4.1" xmlns:xsd="http://www.w3.org/2001/XMLSchema-instance" xsd:noNamespaceSchemaLocation="https://www.web3d.org/specifications/x3d-4.1.xsd">
  <head>
    <component name="GaussianSplats" level="1"/>
    <meta name="title" content="X3D 4.1 Gaussian Splats Pavilion"/>
    <meta name="description" content="1,680 procedural anisotropic 3D Gaussian Splats rendered via native Babylon GaussianSplattingMesh."/>
  </head>
  <Scene>
    <WorldInfo title="Gaussian Splats Pavilion" info='"X3D 4.1 GaussianSplats component demonstration"'/>
    <NavigationInfo type='"EXAMINE" "ANY"' headlight="true"/>
    <Background skyColor="0.015 0.025 0.055, 0.035 0.065 0.14, 0.09 0.14 0.25" skyAngle="0.8 1.5708"/>
    <Viewpoint DEF="HallOverview" description="Pavilion Overview" position="0 2.6 9.4" orientation="1 0 0 -0.14" fieldOfView="0.82" centerOfRotation="0 1.4 0"/>
    <Viewpoint DEF="InsideCore" description="Inside Colonnade" position="0 1.55 2.05" orientation="0 1 0 0" fieldOfView="1.05" centerOfRotation="0 1.55 0"/>
    <Viewpoint DEF="CrownZenith" description="Crown Zenith" position="3.6 6.2 5.4" orientation="-0.68 0.58 0.44 0.88" fieldOfView="0.78" centerOfRotation="0 1.6 0"/>
    <DirectionalLight direction="-0.4 -0.8 -0.45" color="1 0.94 0.86" intensity="2.0"/>
    <Transform DEF="PavilionSplats">
      <GaussianSplats DEF="SplatCloud"
        positions="${pos.join(', ')}"
        scales="${scl.join(', ')}"
        orientations="${ori.join(', ')}"
        opacities="${opa.join(', ')}"
        sphericalHarmonicsDegree0Coef0="${sh0.join(', ')}"/>
    </Transform>
    <Transform translation="0 1.55 0">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.98 0.78 0.35" metallic="1" roughness="0.18" emissiveColor="0.18 0.11 0.03"/></Appearance>
        <Sphere radius="0.34"/>
      </Shape>
    </Transform>
  </Scene>
</X3D>`;
}

const FIRST_LIGHT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE X3D PUBLIC "ISO//Web3D//DTD X3D 4.0//EN" "https://www.web3d.org/specifications/x3d-4.0.dtd">
<X3D profile='Immersive' version='4.0' xmlns:xsd='http://www.w3.org/2001/XMLSchema-instance' xsd:noNamespaceSchemaLocation='https://www.web3d.org/specifications/x3d-4.0.xsd'>
  <head>
    <component name='Shape' level='2'/>
    <component name='ParticleSystems' level='3'/>
    <meta name='title' content='First Light'/>
    <meta name='description' content='Gold orb over a luminous pedestal, turning ring of monoliths, crown glints, and ember fountain. Click the orb to trigger pulse.'/>
  </head>
  <Scene>
    <WorldInfo title='First Light' info='"X3D 4.0 interactive scene"'/>
    <NavigationInfo type='"EXAMINE" "ANY"' headlight='false'/>
    <Viewpoint DEF='Front' description='First Light Front' position='0 2.4 8.2' orientation='1 0 0 -0.145' fieldOfView='0.75' centerOfRotation='0 1.2 0'/>
    <Viewpoint DEF='OrbClose' description='Pedestal &amp; Orb Close' position='2.2 1.9 2.9' orientation='-0.22 0.96 0.14 0.65' fieldOfView='0.72' centerOfRotation='0 1.35 0'/>
    <Viewpoint DEF='AerialCrown' description='Aerial Crown' position='0 7.6 5.2' orientation='1 0 0 -0.96' fieldOfView='0.78' centerOfRotation='0 1.2 0'/>
    <Background skyColor='0.004 0.007 0.025, 0.015 0.035 0.09, 0.05 0.05 0.11, 0.42 0.2 0.11' skyAngle='0.8 1.25 1.5708'
                groundColor='0.004 0.004 0.005, 0.05 0.03 0.025, 0.36 0.18 0.1' groundAngle='1.2 1.5708'/>
    <Fog color='0.36 0.18 0.1' fogType='EXPONENTIAL' visibilityRange='110'/>
    <DirectionalLight DEF='Key' global='true' direction='-0.45 -0.8 -0.4' color='1 0.86 0.7' intensity='3.2' shadows='true'/>
    <DirectionalLight DEF='Rim' global='true' direction='0.2 -0.75 0.63' color='0.5 0.68 1' intensity='1.2'/>
    <PointLight DEF='EmberLight' location='0 2.3 0' color='1 0.5 0.18' intensity='3' attenuation='0 0 1' radius='12'/>
    <PointLight DEF='PlateLight' location='0 0.95 0' color='0.2 0.8 1' intensity='1.2' attenuation='0 0 1' radius='4'/>

    <Transform DEF='FloorDisk' translation='0 -0.05 0'>
      <Shape castShadow='false'>
        <Appearance><PhysicalMaterial baseColor='0.02 0.02 0.025' metallic='0' roughness='0.42'/></Appearance>
        <Cylinder radius='120' height='0.1'/>
      </Shape>
    </Transform>
    <Transform DEF='Pedestal' translation='0 0.45 0'>
      <Shape>
        <Appearance><PhysicalMaterial baseColor='0.06 0.06 0.07' metallic='0.2' roughness='0.42'/></Appearance>
        <Cylinder radius='0.55' height='0.9'/>
      </Shape>
    </Transform>
    <Transform DEF='GlowRing' translation='0 0.915 0'>
      <Shape>
        <Appearance><PhysicalMaterial baseColor='0.02 0.08 0.1' metallic='0' roughness='0.5' emissiveColor='0.1 0.75 0.95'/></Appearance>
        <Cylinder radius='0.5' height='0.03'/>
      </Shape>
    </Transform>

    <Transform DEF='Orb' translation='0 1.6 0'>
      <TouchSensor DEF='Touch' description='Touch the orb'/>
      <Shape>
        <Appearance><PhysicalMaterial DEF='OrbMat' baseColor='1 0.766 0.336' metallic='1' roughness='0.16'/></Appearance>
        <Sphere radius='0.5'/>
      </Shape>
    </Transform>

    <Transform DEF='Ring'>
      <Transform translation='0 0.55 2.2'>
        <Group DEF='Monolith'>
          <Shape>
            <Appearance><PhysicalMaterial baseColor='0.32 0.33 0.36' metallic='1' roughness='0.3'/></Appearance>
            <Box size='0.22 1.1 0.08'/>
          </Shape>
          <Transform translation='0 0 -0.042'>
            <Shape castShadow='false'>
              <Appearance><UnlitMaterial emissiveColor='0.35 0.95 1'/></Appearance>
              <Box size='0.03 0.92 0.004'/>
            </Shape>
          </Transform>
        </Group>
      </Transform>
      <Transform translation='1.1 0.55 1.9053' rotation='0 1 0 0.5236'><Group USE='Monolith'/></Transform>
      <Transform translation='1.9053 0.55 1.1' rotation='0 1 0 1.0472'><Group USE='Monolith'/></Transform>
      <Transform translation='2.2 0.55 0' rotation='0 1 0 1.5708'><Group USE='Monolith'/></Transform>
      <Transform translation='1.9053 0.55 -1.1' rotation='0 1 0 2.0944'><Group USE='Monolith'/></Transform>
      <Transform translation='1.1 0.55 -1.9053' rotation='0 1 0 2.618'><Group USE='Monolith'/></Transform>
      <Transform translation='0 0.55 -2.2' rotation='0 1 0 3.1416'><Group USE='Monolith'/></Transform>
      <Transform translation='-1.1 0.55 -1.9053' rotation='0 1 0 3.6652'><Group USE='Monolith'/></Transform>
      <Transform translation='-1.9053 0.55 -1.1' rotation='0 1 0 4.1888'><Group USE='Monolith'/></Transform>
      <Transform translation='-2.2 0.55 0' rotation='0 1 0 4.7124'><Group USE='Monolith'/></Transform>
      <Transform translation='-1.9053 0.55 1.1' rotation='0 1 0 5.236'><Group USE='Monolith'/></Transform>
      <Transform translation='-1.1 0.55 1.9053' rotation='0 1 0 5.7596'><Group USE='Monolith'/></Transform>
    </Transform>

    <Transform DEF='Crown'>
      <Transform translation='0 1.3 3' rotation='0.7071 0 0.7071 0.9553'>
        <Shape DEF='GlintCool' castShadow='false'><Appearance><UnlitMaterial emissiveColor='0.35 0.95 1'/></Appearance><Box size='0.07 0.07 0.07'/></Shape>
      </Transform>
      <Transform translation='1.1481 1.6 2.7716' rotation='0.7071 0 0.7071 0.9553'>
        <Shape DEF='GlintWarm' castShadow='false'><Appearance><UnlitMaterial emissiveColor='1 0.72 0.36'/></Appearance><Box size='0.07 0.07 0.07'/></Shape>
      </Transform>
      <Transform translation='2.1213 1.3 2.1213' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='2.7716 1.6 1.1481' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
      <Transform translation='3 1.3 0' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='2.7716 1.6 -1.1481' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
      <Transform translation='2.1213 1.3 -2.1213' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='1.1481 1.6 -2.7716' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
      <Transform translation='0 1.3 -3' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='-1.1481 1.6 -2.7716' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
      <Transform translation='-2.1213 1.3 -2.1213' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='-2.7716 1.6 -1.1481' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
      <Transform translation='-3 1.3 0' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='-2.7716 1.6 1.1481' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
      <Transform translation='-2.1213 1.3 2.1213' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintCool'/></Transform>
      <Transform translation='-1.1481 1.6 2.7716' rotation='0.7071 0 0.7071 0.9553'><Shape USE='GlintWarm'/></Transform>
    </Transform>

    <Transform DEF='Fountain' translation='0 2.2 0'>
      <ParticleSystem DEF='Embers' geometryType='SPRITE' maxParticles='12000' particleLifetime='2.8' lifetimeVariation='0.35'
                      particleSize='0.035 0.035' colorKey='0 0.12 1 2.4'>
        <Appearance><UnlitMaterial emissiveColor='1 1 1'/></Appearance>
        <ColorRGBA color='1 0.85 0.55 1, 1 0.45 0.08 1, 0.75 0.12 0.02 0.6, 0.2 0.02 0.01 0'/>
        <PointEmitter DEF='Spout' direction='0 1 0' speed='1.8' variation='0.4' mass='0.05' surfaceArea='0.06'/>
        <ForcePhysicsModel force='0 -0.05 0'/>
        <WindPhysicsModel direction='0.958 0 0.287' speed='0.6' gustiness='0.4' turbulence='0.55'/>
      </ParticleSystem>
    </Transform>

    <TimeSensor DEF='Clock' cycleInterval='40' loop='true'/>
    <OrientationInterpolator DEF='Spin' key='0 0.25 0.5 0.75 1'
        keyValue='0 1 0 0, 0 1 0 1.5708, 0 1 0 3.1416, 0 1 0 4.7124, 0 1 0 6.2832'/>
    <OrientationInterpolator DEF='CounterSpin' key='0 0.125 0.25 0.375 0.5 0.625 0.75 0.875 1'
        keyValue='0 1 0 0, 0 1 0 -1.5708, 0 1 0 -3.1416, 0 1 0 -4.7124, 0 1 0 -6.2832, 0 1 0 -7.854, 0 1 0 -9.4248, 0 1 0 -10.9956, 0 1 0 -12.5664'/>
    <TimeSensor DEF='Breath' cycleInterval='6' loop='true'/>
    <PositionInterpolator DEF='Bob' key='0 0.125 0.25 0.375 0.5 0.625 0.75 0.875 1'
        keyValue='0 1.6 0, 0 1.6424 0, 0 1.66 0, 0 1.6424 0, 0 1.6 0, 0 1.5576 0, 0 1.54 0, 0 1.5576 0, 0 1.6 0'/>
    <TimeSensor DEF='Pulse' cycleInterval='1.8'/>
    <ScalarInterpolator DEF='BurstSpeed' key='0 0.08 1' keyValue='1.8 6 1.8'/>
    <ScalarInterpolator DEF='Flash' key='0 0.06 1' keyValue='3 16 3'/>
    <ColorInterpolator DEF='Glow' key='0 0.15 1' keyValue='0 0 0, 1 0.38 0.06, 0 0 0'/>

    <ROUTE fromNode='Clock' fromField='fraction_changed' toNode='Spin' toField='set_fraction'/>
    <ROUTE fromNode='Spin' fromField='value_changed' toNode='Ring' toField='set_rotation'/>
    <ROUTE fromNode='Clock' fromField='fraction_changed' toNode='CounterSpin' toField='set_fraction'/>
    <ROUTE fromNode='CounterSpin' fromField='value_changed' toNode='Crown' toField='set_rotation'/>
    <ROUTE fromNode='Breath' fromField='fraction_changed' toNode='Bob' toField='set_fraction'/>
    <ROUTE fromNode='Bob' fromField='value_changed' toNode='Orb' toField='set_translation'/>
    <ROUTE fromNode='Touch' fromField='touchTime' toNode='Pulse' toField='set_startTime'/>
    <ROUTE fromNode='Pulse' fromField='fraction_changed' toNode='BurstSpeed' toField='set_fraction'/>
    <ROUTE fromNode='BurstSpeed' fromField='value_changed' toNode='Spout' toField='set_speed'/>
    <ROUTE fromNode='Pulse' fromField='fraction_changed' toNode='Flash' toField='set_fraction'/>
    <ROUTE fromNode='Flash' fromField='value_changed' toNode='EmberLight' toField='set_intensity'/>
    <ROUTE fromNode='Pulse' fromField='fraction_changed' toNode='Glow' toField='set_fraction'/>
    <ROUTE fromNode='Glow' fromField='value_changed' toNode='OrbMat' toField='set_emissiveColor'/>
  </Scene>
</X3D>`;

function buildPbrNurbsXml(): string {
  // Build 11x11 ElevationGrid heights cleanly
  const heights: string[] = [];
  for (let j = 0; j < 11; j++) {
    for (let i = 0; i < 11; i++) {
      const x = (i - 5) * 0.45, z = (j - 5) * 0.45;
      const r = Math.hypot(x, z);
      const h = 0.25 * Math.cos(r * 1.6) * Math.exp(-r * 0.28);
      heights.push(h.toFixed(4));
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Full" version="4.1" xmlns:xsd="http://www.w3.org/2001/XMLSchema-instance" xsd:noNamespaceSchemaLocation="https://www.web3d.org/specifications/x3d-4.1.xsd">
  <head>
    <component name="NURBS" level="4"/>
    <component name="Shape" level="4"/>
    <meta name="title" content="X3D 4.1 PBR, NURBS &amp; ElevationGrid Atelier"/>
  </head>
  <Scene>
    <WorldInfo title="PBR &amp; NURBS Atelier"/>
    <NavigationInfo type='"EXAMINE" "ANY"' headlight="true"/>
    <Background skyColor="0.025 0.032 0.048, 0.08 0.11 0.18" skyAngle="1.4"/>
    <DirectionalLight direction="-0.6 -0.85 -0.45" color="1 0.96 0.9" intensity="2.6"/>
    <DirectionalLight direction="0.7 -0.4 0.5" color="0.45 0.72 1" intensity="1.2"/>

    <ViewpointGroup description="Studio Views">
      <Viewpoint DEF="Hero34" description="Hero Three-Quarter" position="4.2 3.1 5.6" orientation="-0.36 0.89 0.26 0.72" centerOfRotation="0 1.0 0" fieldOfView="0.72"/>
      <Viewpoint DEF="NurbsCanopy" description="NURBS Canopy" position="-3.4 2.8 4.1" orientation="0.34 0.89 -0.26 0.74" centerOfRotation="0 1.4 0" fieldOfView="0.75"/>
      <OrthoViewpoint DEF="PlanOrtho" description="Plan Orthographic" position="0 8.5 0.01" orientation="1 0 0 -1.5708" fieldOfView="-4.2 -4.2 4.2 4.2" centerOfRotation="0 0 0"/>
      <OrthoViewpoint DEF="FrontOrtho" description="Front Orthographic" position="0 1.2 9" orientation="0 0 1 0" fieldOfView="-4.2 -2.6 4.2 2.6" centerOfRotation="0 1.2 0"/>
    </ViewpointGroup>

    <!-- Sculpted ElevationGrid Plinth -->
    <Transform DEF="TerrainPlinth" translation="-3.0 -0.1 -3.0">
      <Shape>
        <Appearance>
          <PhysicalMaterial baseColor="0.16 0.21 0.28" metallic="0.15" roughness="0.58"/>
          <PixelTexture image="4 4 3 0x223344 0x2c4257 0x223344 0x2c4257 0x2c4257 0x38556e 0x2c4257 0x38556e 0x223344 0x2c4257 0x223344 0x2c4257 0x2c4257 0x38556e 0x2c4257 0x38556e"/>
        </Appearance>
        <ElevationGrid xDimension="11" zDimension="11" xSpacing="0.6" zSpacing="0.6" height="${heights.join(' ')}" creaseAngle="1.2" solid="false"/>
      </Shape>
    </Transform>

    <!-- Brushed Brass, Copper & Obsidian PBR Spheres -->
    <Transform DEF="GoldSphere" translation="-1.6 1.05 0">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.98 0.78 0.36" metallic="1.0" roughness="0.16"/></Appearance>
        <Sphere radius="0.62"/>
      </Shape>
    </Transform>
    <Transform DEF="CopperTorusCrystal" translation="0 1.15 0">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.92 0.44 0.31" metallic="0.95" roughness="0.24"/></Appearance>
        <Cone bottomRadius="0.65" height="1.35"/>
      </Shape>
    </Transform>
    <Transform DEF="CobaltGlassCylinder" translation="1.6 0.95 0">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.18 0.72 0.95" metallic="0.2" roughness="0.08" transparency="0.35"/></Appearance>
        <Cylinder radius="0.48" height="1.2"/>
      </Shape>
    </Transform>

    <!-- X3D 4.1 NURBS Wave Canopy -->
    <Transform DEF="WaveCanopy" translation="0 2.35 -0.6">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.42 0.88 0.95" metallic="0.6" roughness="0.22"/></Appearance>
        <NurbsPatchSurface uDimension="4" vDimension="4" uOrder="4" vOrder="4" uTessellation="24" vTessellation="24"
          uKnot="0 0 0 0 1 1 1 1" vKnot="0 0 0 0 1 1 1 1" solid="false">
          <Coordinate containerField="controlPoint" point="
            -2.4 0.1 -1.2, -0.8 0.75 -1.2, 0.8 -0.45 -1.2, 2.4 0.25 -1.2,
            -2.4 -0.35 -0.4, -0.8 0.95 -0.4, 0.8 0.85 -0.4, 2.4 -0.3 -0.4,
            -2.4 0.35 0.4, -0.8 -0.6 0.4, 0.8 0.95 0.4, 2.4 0.4 0.4,
            -2.4 -0.1 1.2, -0.8 0.45 1.2, 0.8 -0.35 1.2, 2.4 0.15 1.2"/>
        </NurbsPatchSurface>
      </Shape>
    </Transform>

    <!-- X3D 4.1 TriangleSet Prism with Tangent -->
    <Transform DEF="PrismFacet" translation="0 0.45 1.75">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.95 0.62 0.18" metallic="0.85" roughness="0.2"/></Appearance>
        <TriangleSet solid="false">
          <Coordinate point="-0.65 0 0.35, 0.65 0 0.35, 0 0.85 -0.1, 0.65 0 0.35, 0 0 -0.65, 0 0.85 -0.1, 0 0 -0.65, -0.65 0 0.35, 0 0.85 -0.1"/>
          <Tangent vector="1 0 0 1, 1 0 0 1, 1 0 0 1, 0 0 -1 1, 0 0 -1 1, 0 0 -1 1, -1 0 1 1, -1 0 1 1, -1 0 1 1"/>
        </TriangleSet>
      </Shape>
    </Transform>
  </Scene>
</X3D>`;
}

const HANIM_RIG_XML = `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Immersive" version="4.1" xmlns:xsd="http://www.w3.org/2001/XMLSchema-instance" xsd:noNamespaceSchemaLocation="https://www.web3d.org/specifications/x3d-4.1.xsd">
  <head>
    <component name="HAnim" level="2"/>
    <meta name="title" content="Articulated HAnim Rig &amp; X3D 4.1 Pose"/>
  </head>
  <Scene>
    <WorldInfo title="Articulated HAnim Kinetic Rig"/>
    <NavigationInfo type='"EXAMINE" "ANY"' headlight="true"/>
    <Background skyColor="0.02 0.025 0.04, 0.05 0.08 0.14" skyAngle="1.4"/>
    <Viewpoint DEF="FrontRig" description="Rig Front" position="0 1.4 4.2" orientation="1 0 0 -0.06" centerOfRotation="0 1.1 0" fieldOfView="0.72"/>
    <Viewpoint DEF="SideRig" description="Rig Profile" position="3.8 1.4 1.6" orientation="0 1 0 1.15" centerOfRotation="0 1.1 0" fieldOfView="0.72"/>
    <DirectionalLight direction="-0.4 -0.8 -0.4" color="1 0.94 0.88" intensity="2.4"/>

    <Transform translation="0 -0.02 0">
      <Shape><Appearance><PhysicalMaterial baseColor="0.09 0.11 0.15" metallic="0.1" roughness="0.7"/></Appearance><Cylinder radius="2.2" height="0.04"/></Shape>
    </Transform>

    <HAnimHumanoid DEF="BotHumanoid" name="KineticBot" version="2.0">
      <HAnimJoint DEF="Pelvis" containerField="skeleton" name="humanoid_root" center="0 0.95 0">
        <HAnimSegment name="sacrum">
          <Transform translation="0 0.95 0">
            <Shape><Appearance><PhysicalMaterial baseColor="0.22 0.28 0.36" metallic="0.8" roughness="0.28"/></Appearance><Box size="0.34 0.16 0.2"/></Shape>
          </Transform>
        </HAnimSegment>
        <HAnimJoint DEF="Spine" name="vl5" center="0 1.05 0">
          <HAnimSegment name="torso">
            <Transform translation="0 1.3 0">
              <Shape><Appearance><PhysicalMaterial baseColor="0.18 0.65 0.92" metallic="0.7" roughness="0.25"/></Appearance><Box size="0.38 0.42 0.22"/></Shape>
            </Transform>
          </HAnimSegment>
          <HAnimJoint DEF="Neck" name="vc7" center="0 1.56 0">
            <HAnimSegment name="head">
              <Transform translation="0 1.72 0">
                <Shape><Appearance><PhysicalMaterial baseColor="0.92 0.78 0.35" metallic="0.95" roughness="0.2"/></Appearance><Sphere radius="0.14"/></Shape>
              </Transform>
            </HAnimSegment>
          </HAnimJoint>
          <HAnimJoint DEF="RShoulder" name="r_shoulder" center="-0.28 1.48 0">
            <HAnimSegment name="r_upperarm">
              <Transform translation="-0.28 1.28 0">
                <Shape><Appearance><PhysicalMaterial baseColor="0.75 0.82 0.9" metallic="0.85" roughness="0.25"/></Appearance><Cylinder radius="0.055" height="0.36"/></Shape>
              </Transform>
            </HAnimSegment>
            <HAnimJoint DEF="RElbow" name="r_elbow" center="-0.28 1.08 0">
              <HAnimSegment name="r_forearm">
                <Transform translation="-0.28 0.9 0">
                  <Shape><Appearance><PhysicalMaterial baseColor="0.22 0.88 0.76" metallic="0.6" roughness="0.3"/></Appearance><Cylinder radius="0.045" height="0.32"/></Shape>
                </Transform>
              </HAnimSegment>
            </HAnimJoint>
          </HAnimJoint>
          <HAnimJoint DEF="LShoulder" name="l_shoulder" center="0.28 1.48 0">
            <HAnimSegment name="l_upperarm">
              <Transform translation="0.28 1.28 0">
                <Shape><Appearance><PhysicalMaterial baseColor="0.75 0.82 0.9" metallic="0.85" roughness="0.25"/></Appearance><Cylinder radius="0.055" height="0.36"/></Shape>
              </Transform>
            </HAnimSegment>
            <HAnimJoint DEF="LElbow" name="l_elbow" center="0.28 1.08 0">
              <HAnimSegment name="l_forearm">
                <Transform translation="0.28 0.9 0">
                  <Shape><Appearance><PhysicalMaterial baseColor="0.22 0.88 0.76" metallic="0.6" roughness="0.3"/></Appearance><Cylinder radius="0.045" height="0.32"/></Shape>
                </Transform>
              </HAnimSegment>
            </HAnimJoint>
          </HAnimJoint>
        </HAnimJoint>
      </HAnimJoint>
    </HAnimHumanoid>

    <TimeSensor DEF="WaveClock" cycleInterval="4.5" loop="true"/>
    <OrientationInterpolator DEF="ArmWave" key="0 0.25 0.5 0.75 1" keyValue="0 0 1 0.15, 0 0 1 1.35, 0 0 1 0.4, 0 0 1 1.35, 0 0 1 0.15"/>
    <OrientationInterpolator DEF="ForearmBend" key="0 0.5 1" keyValue="1 0 0 -0.25, 1 0 0 -1.05, 1 0 0 -0.25"/>
    <OrientationInterpolator DEF="TorsoTwist" key="0 0.25 0.5 0.75 1" keyValue="0 1 0 0, 0 1 0 0.25, 0 1 0 0, 0 1 0 -0.25, 0 1 0 0"/>

    <ROUTE fromNode="WaveClock" fromField="fraction_changed" toNode="ArmWave" toField="set_fraction"/>
    <ROUTE fromNode="ArmWave" fromField="value_changed" toNode="LShoulder" toField="set_rotation"/>
    <ROUTE fromNode="WaveClock" fromField="fraction_changed" toNode="ForearmBend" toField="set_fraction"/>
    <ROUTE fromNode="ForearmBend" fromField="value_changed" toNode="LElbow" toField="set_rotation"/>
    <ROUTE fromNode="WaveClock" fromField="fraction_changed" toNode="TorsoTwist" toField="set_fraction"/>
    <ROUTE fromNode="TorsoTwist" fromField="value_changed" toNode="Spine" toField="set_rotation"/>
  </Scene>
</X3D>`;

function buildShadersGeometryLabXml(): string {
  // Parametric helix for Extrusion spine + IndexedLineSet ribbon + PointSet points
  const spine: string[] = [];
  const linePts: string[] = [];
  const lineCols: string[] = [];
  const lineIdx: number[] = [];
  const pts: string[] = [];
  const ptCols: string[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, a = t * Math.PI * 4;
    const r = 1.25;
    const x = Math.cos(a) * r, y = (t - 0.5) * 2.2, z = Math.sin(a) * r;
    spine.push(`${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`);
    linePts.push(`${(x * 1.35).toFixed(3)} ${y.toFixed(3)} ${(z * 1.35).toFixed(3)}`);
    lineCols.push(`${(0.2 + 0.8 * t).toFixed(2)} ${(0.9 - 0.5 * t).toFixed(2)} 1.0`);
    lineIdx.push(i);
    if (i % 2 === 0) {
      pts.push(`${(x * 1.55).toFixed(3)} ${(y + 0.15).toFixed(3)} ${(z * 1.55).toFixed(3)}`);
      ptCols.push(`1.0 ${(0.3 + 0.7 * t).toFixed(2)} 0.25`);
    }
  }
  lineIdx.push(-1);

  return `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Full" version="4.0" xmlns:xsd="http://www.w3.org/2001/XMLSchema-instance" xsd:noNamespaceSchemaLocation="https://www.web3d.org/specifications/x3d-4.0.xsd">
  <head>
    <meta name="title" content="Geometry, Ribbons, Points &amp; Text Lab"/>
  </head>
  <Scene>
    <WorldInfo title="Geometry &amp; Shader Primitives Lab"/>
    <NavigationInfo type='"EXAMINE" "ANY"' headlight="true"/>
    <Background skyColor="0.02 0.03 0.05, 0.05 0.08 0.14" skyAngle="1.57"/>
    <Viewpoint DEF="LabMain" description="Lab Overview" position="0 1.4 6.2" orientation="1 0 0 -0.15" centerOfRotation="0 0 0" fieldOfView="0.78"/>
    <Viewpoint DEF="LabSide" description="Helix Profile" position="5.4 0.8 0" orientation="0 1 0 1.5708" centerOfRotation="0 0 0" fieldOfView="0.78"/>
    <SpotLight location="0 4.5 2.5" direction="0 -0.9 -0.4" color="0.4 0.88 1" intensity="3.2" cutOffAngle="0.75" beamWidth="0.35"/>

    <Transform DEF="HelixExtrusion">
      <Shape>
        <Appearance><PhysicalMaterial baseColor="0.92 0.72 0.35" metallic="0.95" roughness="0.18"/></Appearance>
        <Extrusion crossSection="-0.09 -0.09, 0.09 -0.09, 0.09 0.09, -0.09 0.09, -0.09 -0.09"
          spine="${spine.join(', ')}" creaseAngle="1.2"/>
      </Shape>
    </Transform>

    <Transform DEF="RibbonOrbit">
      <Shape>
        <Appearance>
          <UnlitMaterial emissiveColor="1 1 1"/>
          <LineProperties linewidthScaleFactor="4"/>
        </Appearance>
        <IndexedLineSet coordIndex="${lineIdx.join(' ')}">
          <Coordinate point="${linePts.join(', ')}"/>
          <Color color="${lineCols.join(', ')}"/>
        </IndexedLineSet>
      </Shape>
    </Transform>

    <Transform DEF="PointHalo">
      <Shape>
        <Appearance>
          <UnlitMaterial emissiveColor="1 1 1"/>
          <PointProperties pointSizeScaleFactor="14" pointSizeMinValue="4" pointSizeMaxValue="24" attenuation="1 0.08 0.02"/>
        </Appearance>
        <PointSet>
          <Coordinate point="${pts.join(', ')}"/>
          <Color color="${ptCols.join(', ')}"/>
        </PointSet>
      </Shape>
    </Transform>

    <Billboard axisOfRotation="0 1 0">
      <Transform translation="0 1.75 0">
        <Shape>
          <Appearance><UnlitMaterial emissiveColor="0.4 0.95 1"/></Appearance>
          <Text string='"X3D 4.1 · BABYLON" "RENDER STUDIO"'>
            <FontStyle size="0.34" justify='"MIDDLE" "MIDDLE"' style="BOLD" family='"SANS"'/>
          </Text>
        </Shape>
      </Transform>
    </Billboard>
  </Scene>
</X3D>`;
}

export const SAMPLE_SCENES: SampleScene[] = [
  {
    id: 'first-light',
    title: 'First Light',
    subtitle: 'PBR gold orb, 12 DEF/USE monoliths, ember ParticleSystem & 13 live ROUTEs',
    x3dVersion: '4.0',
    tags: ['PBR', 'ParticleSystem', 'TouchSensor', 'ROUTE'],
    getXml: () => FIRST_LIGHT_XML,
  },
  {
    id: 'gaussian-pavilion',
    title: 'Gaussian Splats Pavilion',
    subtitle: '1,680 anisotropic 3D Gaussian Splats rendered on native GaussianSplattingMesh',
    x3dVersion: '4.1',
    tags: ['X3D 4.1', 'GaussianSplats', 'Viewpoints'],
    getXml: buildGaussianPavilionXml,
  },
  {
    id: 'pbr-nurbs-studio',
    title: 'PBR, NURBS & Terrain Atelier',
    subtitle: 'NurbsPatchSurface, ElevationGrid, TriangleSet + Tangent, OrthoViewpoint & ViewpointGroup',
    x3dVersion: '4.1',
    tags: ['X3D 4.1', 'NURBS', 'OrthoViewpoint', 'Tangent'],
    getXml: buildPbrNurbsXml,
  },
  {
    id: 'hanim-rig',
    title: 'HAnim Kinematic Rig',
    subtitle: 'Articulated HAnimHumanoid hierarchy with live joint TimeSensor & OrientationInterpolators',
    x3dVersion: '4.1',
    tags: ['X3D 4.1', 'HAnim', 'TimeSensor'],
    getXml: () => HANIM_RIG_XML,
  },
  {
    id: 'shaders-geometry-lab',
    title: 'Geometry, Ribbons & Text Lab',
    subtitle: 'Extrusion helix, wide IndexedLineSet ribbons, PointProperties disc halo & Billboard Text',
    x3dVersion: '4.0',
    tags: ['Extrusion', 'LineProperties', 'PointProperties', 'Text'],
    getXml: buildShadersGeometryLabXml,
  },
];
