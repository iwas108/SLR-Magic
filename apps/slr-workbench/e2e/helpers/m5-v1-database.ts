import Database from 'better-sqlite3';

const BENCHMARK_TITLES: readonly string[] = [
  'Edge Digital Twin for Autonomous Motor Actuation on STM32',
  'Predictive Maintenance Digital Twin on Edge Computing for CNC Milling',
  'Embedded Digital Twin Architecture for Quadrotor UAV State Estimation',
  'Microcontroller-Based Digital Twin for Lithium-Ion Battery SOH Tracking',
  'Real-Time Edge Digital Twin for Robotic Gripper Slip Prediction',
  'FPGA-Accelerated Digital Twin for Permanent Magnet Synchronous Motor Drive',
  'Low-Power Edge Digital Twin for Smart Greenhouse Microclimate Actuation',
  'Embedded Cyber-Physical Twin for Wind Turbine Blade Pitch Optimization',
  'Digital Twin on Microcontroller for Hydroelectric Governor Speed Control',
  'Edge Computing Digital Twin for Industrial Chiller Energy Optimization',
  'Lightweight Digital Twin on Embedded Cortex-M4 for Pipeline Leak Localization',
  'Hardware-in-the-Loop Digital Twin for DC Microgrid Converter Protection',
  'Edge-Deployable Digital Twin for Injection Molding Pressure Regulation',
  'Wearable Edge Digital Twin for Exoskeleton Joint Torque Adaptation',
  'Embedded Digital Twin for Centrifugal Pump Cavitation Detection',
  'Real-Time Embedded Twin for Additive Manufacturing Melt Pool Temperature',
  'Edge-Based Digital Twin for Belt Conveyor Dynamic Tension Control',
  'Digital Twin on STM32F7 for Rotary Inverted Pendulum Balancing',
  'Embedded Digital Twin for Induction Machine Thermal Model Tracking',
  'Edge Neural Digital Twin for Selective Laser Sintering Defect Prevention',
  'Microcontroller Digital Twin for Solar Inverter MPPT Regulation',
  'Edge-Accelerated Digital Twin for Robotic Arm Vibration Suppression',
  'Real-Time Digital Twin on Embedded Jetson for Subsea Actuator Monitoring',
  'Lightweight Digital Twin for Thermal Runaway Warning in Battery Packs',
  'Embedded Digital Twin for Pneumatic Cylinder Position Estimation',
  'Edge Computing Twin for Hydraulic Press Pressure Cycling Control',
  'FPGA-Based Digital Twin for High-Frequency Switched Reluctance Motor',
  'Edge Digital Twin for Precision Agriculture Drip Irrigation Valve Actuation',
  'Embedded Digital Twin for Autonomous Underwater Vehicle Navigation',
  'Real-Time Microcontroller Twin for Transformer Hot-Spot Temperature',
  'Edge Digital Twin on Cortex-M7 for High-Speed Spindle Bearing Prognostics',
  'Embedded Twin for Electric Vehicle Traction Inverter Gate Driver Health',
  'Edge Digital Twin for Water Distribution Network Surge Pressure Observer',
  'Microcontroller Edge Twin for Compressor Valve Discharge Dynamics',
  'Real-Time Embedded Digital Twin for Prosthetic Hand Grip Optimization',
  'FPGA Digital Twin for Active Magnetic Bearing Rotor Levitation',
  'Edge Digital Twin for Industrial Heat Exchanger Fouling Rate Tracking',
  'Embedded Digital Twin for Industrial Steam Turbine Valve Servo Actuation',
];

const AUDIT_RECORDS: ReadonlyArray<{
  readonly title: string;
  readonly abstract: string;
}> = [
  {
    title: 'Systematic Literature Review of Digital Twin Architectures in Smart Manufacturing',
    abstract: 'This systematic review synthesizes literature on architectural patterns for industrial cyber-physical systems.',
  },
  {
    title: 'Bibliometric Survey of Edge Computing Applications for Cyber-Physical Systems',
    abstract: 'A bibliometric analysis mapping publication trajectories and citation networks across edge intelligence paradigms.',
  },
  {
    title: 'Scoping Review on Embedded Machine Learning and Digital Twins for Industrial IoT',
    abstract: 'We present a scoping review categorizing edge machine learning frameworks across secondary manufacturing literature.',
  },
  {
    title: 'State-of-the-Art Survey on Cyber-Physical System State Estimation Paradigms',
    abstract: 'This survey evaluates secondary taxonomies and qualitative classifications of Kalman filter and observer twins.',
  },
  {
    title: 'Systematic Review of Model-Based Engineering Tools for Distributed Twins',
    abstract: 'A comprehensive systematic review of software tooling and engineering languages for digital twins.',
  },
  {
    title: 'Comprehensive Survey of Industrial Internet of Things and Cloud-Based Twins',
    abstract: 'This survey examines enterprise standards, cloud communication brokers, and semantic ontology tools.',
  },
  {
    title: 'Connected Vehicular Network Digital Twin for Multi-Hop Urban Traffic Routing',
    abstract: 'We deploy a vehicular network edge digital twin for cooperative urban intersection collision warning routing.',
  },
  {
    title: 'Patient Digital Twin for Intensive Care Hemodynamic Instability Prediction',
    abstract: 'A clinical patient digital twin estimating arterial blood pressure dynamics from bedside sensor streams.',
  },
  {
    title: 'Clinical Wearable Digital Twin for Ambulatory Cardiac Arrhythmia Detection',
    abstract: 'Wearable ECG monitoring with an edge clinical digital twin for automated telemetry and atrial fibrillation flags.',
  },
  {
    title: 'Metaverse-Based Virtual Reality Twin for Collaborative Architectural Walkthroughs',
    abstract: 'We construct an immersive metaverse digital twin rendering 3D BIM models for virtual architectural walkthroughs.',
  },
  {
    title: '6G Ultra-Reliable Low-Latency Network Digital Twin for Massive MIMO Slicing',
    abstract: 'A 6G wireless cellular edge digital twin optimizing beamforming matrices and spectrum allocation.',
  },
  {
    title: 'Mobile Edge Computing Digital Twin for Dynamic Server Task Offloading',
    abstract: 'We formulate a Lyapunov optimization problem for wireless task offloading between base stations and cloud.',
  },
  {
    title: 'Clinical Digital Twin for Glucose Dynamics Estimation in Type-1 Diabetes',
    abstract: 'An ambulatory patient digital twin modeling metabolic insulin absorption from continuous glucose monitor logs.',
  },
  {
    title: 'Vehicular Edge Cloud Digital Twin for Highway Platooning Coordination',
    abstract: 'A vehicular communications observer analyzing vehicle-to-everything latency across highway convoy platoons.',
  },
  {
    title: 'IoT Edge Dashboard for Real-Time Factory Floor Vibration Visualization',
    abstract: 'An embedded web server running on an industrial gateway providing dashboard visualization for operator monitors.',
  },
  {
    title: 'Low-Cost Smart Meter Monitoring Only Node with Local Display Telemetry',
    abstract: 'A microcontroller unit capturing electrical current waveforms for monitoring only telemetry on an LCD screen.',
  },
  {
    title: 'Web-Based Monitoring Dashboard for Decentralized Wastewater Treatment Plant',
    abstract: 'We present a web-based SCADA visualization dashboard reporting dissolved oxygen concentrations in aeration tanks.',
  },
  {
    title: 'Ambiguous Sensor Network Deployment for Commercial Building Thermal Comfort',
    abstract: 'An ambiguous prototype deployment logging temperature and humidity readings for indoor visualization consoles.',
  },
  {
    title: 'Edge Gateway Dashboard Architecture for Valve Openness Visualization',
    abstract: 'A lightweight gateway server hosting web telemetry dashboards for remote visual inspection of pipeline valves.',
  },
  {
    title: 'Supervisory Control and Data Acquisition Monitoring Only Panel for Pumping Stations',
    abstract: 'A monitoring only HMI touch panel displaying water level and pump on/off status without observer physics models.',
  },
  {
    title: 'Telemetry Visualization Terminal for Wind Park Supervisory Monitoring',
    abstract: 'A visualization portal streaming wind speed and blade rotational speed readings for maintenance staff dashboards.',
  },
  {
    title: 'Local Status Dashboard for Photovoltaic Array Inverter Performance Monitoring',
    abstract: 'An embedded dashboard interface logging DC bus voltage and ambient irradiance for solar inverter visual inspection.',
  },
];

const DISAGREEMENT_TITLES: readonly string[] = [
  'Edge Digital Twin for Brushless DC Motor Sensorless Speed Control on STM32',
  'Embedded Digital Twin Observer for Lithium-Ion Battery SOC and SOH Estimation',
  'Real-Time Edge Digital Twin for Hydraulic Excavator Boom Position Tracking',
  'Microcontroller Digital Twin for Industrial Induction Motor Stator Fault Diagnosis',
  'Edge-Based Cyber-Physical Twin for Three-Phase Inverter Current Ripple Reduction',
  'Embedded Digital Twin for Selective Laser Melting Process Temperature Regulation',
  'Real-Time Digital Twin on Cortex-M7 for Dual-Rotor Wind Generator Control',
  'Edge Digital Twin for Autonomous Mobile Robot Wheel Odometry Error Correction',
  'Microcontroller-Deployable Digital Twin for Pipeline Transient Pressure Oscillation',
  'Embedded Digital Twin for Thermoelectric Cooler Heat Flux Tracking',
  'Edge Digital Twin for Robotic Deburring Force and Depth Estimation',
  'Real-Time Digital Twin on DSP for High-Speed Centrifugal Compressor Anti-Surge',
];

export function createM5V1Database(filePath: string): void {
  const db = new Database(filePath);
  db.exec(`
    CREATE TABLE papers (
      id TEXT PRIMARY KEY,
      Title TEXT,
      Abstract TEXT,
      Authors TEXT,
      Year TEXT,
      DOI TEXT,
      Author_Keywords TEXT,
      Index_Terms TEXT,
      Venue TEXT,
      Document_Type TEXT,
      EID TEXT,
      Citation_Count TEXT,
      Import_Source TEXT,
      Source TEXT,
      Final_Decision TEXT,
      Exclusion_Code TEXT,
      Stage TEXT,
      Notes TEXT,
      is_benchmark TEXT
    );
    CREATE TABLE extractions (
      paper_id TEXT PRIMARY KEY,
      final_decision TEXT,
      exclusion_code TEXT,
      stage TEXT
    );
  `);

  const insertPaper = db.prepare(
    'INSERT INTO papers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  // 1. 38 included primary empirical benchmarks
  BENCHMARK_TITLES.forEach((title, idx) => {
    const i = idx + 1;
    insertPaper.run(
      `bench-${i}`,
      title,
      `We deploy an edge digital twin observer on an embedded microcontroller with 2 ms latency on hardware testbed for ${title.toLowerCase()}.`,
      'Lovelace, A.; Turing, A.',
      '2025',
      `10.1000/bench.${i}`,
      'digital twin; edge computing; microcontroller',
      'actuation; embedded observer',
      'IEEE Trans. Ind. Electron.',
      'Article',
      `eid-b-${i}`,
      '14',
      'Scopus',
      'S1',
      'INCLUDE',
      null,
      'STAGE_1',
      'v1 included benchmark study',
      '1'
    );
  });

  // 2 missed benchmark studies: genuine empirical primary studies missed by Stage 1 AI due to out-of-scope domain keywords
  insertPaper.run(
    'bench-39',
    'Edge Digital Twin for Autonomous Vehicular Powertrain Thermal Management',
    'We develop an experimental edge digital twin on an automotive ECU microcontroller for vehicular powertrain thermal regulation. Real-time in-vehicle CAN bus measurements demonstrate 4 ms execution latency.',
    'Benz, C.; Daimler, G.',
    '2025',
    '10.1000/bench.39',
    'digital twin; vehicular; ECU',
    'powertrain; thermal',
    'IEEE Trans. Veh. Technol.',
    'Article',
    'eid-b-39',
    '22',
    'Scopus',
    'S1',
    'INCLUDE',
    null,
    'STAGE_1',
    'v1 included benchmark study',
    '1'
  );
  insertPaper.run(
    'bench-40',
    'Real-Time Edge Digital Twin for Collaborative Robot Arm Dynamic Task Offloading',
    'We evaluate an embedded digital twin for cooperative manipulator trajectory tracking with task offloading between edge controller and joint drives, achieving sub-millisecond servo synchronization.',
    'Kapeka, K.; Asimov, I.',
    '2025',
    '10.1000/bench.40',
    'digital twin; task offloading; robotics',
    'manipulator; servo',
    'IEEE Robot. Autom. Lett.',
    'Article',
    'eid-b-40',
    '18',
    'Scopus',
    'S1',
    'INCLUDE',
    null,
    'STAGE_1',
    'v1 included benchmark study',
    '1'
  );

  // 2. 22 varied realistic AI-excluded records for Stage 1 exclusion audit
  AUDIT_RECORDS.forEach((rec, idx) => {
    const i = idx + 1;
    insertPaper.run(
      `audit-excl-${i}`,
      rec.title,
      rec.abstract,
      'Reviewer, R.; Analyst, A.',
      '2025',
      `10.1000/audit.${i}`,
      'digital twin; exclusion',
      'evaluation',
      'Twin Reviews & Systems',
      'Review',
      `eid-aud-${i}`,
      '8',
      'Scopus',
      'S1',
      'EXCLUDE',
      'EC-1',
      'STAGE_1',
      'v1 excluded study for audit testing',
      '0'
    );
  });

  // 3. 12 disagreement records (v1 = EXCLUDE, v2 Mock Stage 1 will INCLUDE because edge digital twin)
  DISAGREEMENT_TITLES.forEach((title, idx) => {
    const i = idx + 1;
    insertPaper.run(
      `disagree-${i}`,
      title,
      `Experimental evaluation of edge digital twin protocols on microcontrollers with real-time feedback (${i}).`,
      'Engineer, E.; Scientist, S.',
      '2025',
      `10.1000/disagree.${i}`,
      'digital twin; edge',
      'protocol',
      'IEEE Sensors J.',
      'Article',
      `eid-dis-${i}`,
      '5',
      'Scopus',
      'S1',
      'EXCLUDE',
      'EC-1',
      'STAGE_1',
      'v1 excluded due to prompt phrasing',
      '0'
    );
  });

  db.close();
}
