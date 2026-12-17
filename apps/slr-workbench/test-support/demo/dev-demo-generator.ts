const REALISTIC_SAMPLE_ABSTRACT = `Background: Industrial digital twins enable continuous lifecycle monitoring and predictive maintenance. However, conventional architectures rely on high-latency cloud backends that cannot satisfy stringent timing guarantees for safety-critical closed-loop drive applications.

Objective: This paper investigates the design, embedded implementation, and experimental validation of an edge-deployed digital twin executing directly on resource-constrained dual-core microcontrollers to provide deterministic microsecond-scale state estimation.

Methodology: We formulate a unified physics-informed reduced-order dynamic model of an edge-coupled induction machine, capturing nonlinear electromagnetic flux linkages and transient rotor heat dissipation. A high-bandwidth discrete-time extended Kalman filter (EKF) is synthesized directly in fixed-point arithmetic with square-root matrix factorization to prevent numerical instability. The execution pipeline partitions real-time differential equation integration onto an ARM Cortex-M7 core running at 480 MHz, while asynchronous parameter telemetry runs concurrently on an ARM Cortex-M4 auxiliary core.

Experimental Setup: The experimental testbed consists of a 3.7 kW induction motor coupled to a regenerative dynamometer load. Sensor inputs including three-phase currents, voltages, and surface infrared thermopiles are acquired at 20 kHz using synchronized 16-bit SAR ADCs. Telemetry is evaluated across deterministic CANopen FD and TSN industrial Ethernet links.

Quantitative Results: In-situ benchmark measurements verify that the complete state estimation cycle executes in 124.6 microseconds, safely below the 250 microsecond control deadline. Across dynamic step load changes from 10% to 100% rated torque, the embedded observer achieves a root-mean-square torque estimation error of 1.42%. Transient temperature predictions track fiber-optic stator embedded sensors within 1.8 degrees Celsius over an unbroken 120-minute thermal stress endurance test.

Conclusion: The presented architecture demonstrates that deterministic digital twins can be deployed directly onto embedded hardware without external accelerators or cloud connectivity, delivering reproducible state estimation for intelligent drive systems.`;

const BACKGROUND_TEMPLATES = [
  'Industrial cyber-physical infrastructure demands continuous state observation, dynamic fault prognosis, and deterministic closed-loop actuation under tight computational constraints.',
  'Recent advances in edge computing and physical modelling enable embedded digital twins to execute directly alongside industrial equipment without relying on remote cloud connectivity.',
  'Energy-intensive industrial processes such as variable-speed motor drives, chemical reactors, and microgrid converters require microsecond-scale predictive estimation to prevent catastrophic failures.',
  'Condition-based maintenance and lifecycle management for mission-critical machinery increasingly rely on digital replicas that synchronize physical sensor streams with high-fidelity analytical models.',
  'Modern edge-deployed supervisory systems must balance numerical simulation accuracy against strict hardware limitations in memory, processing throughput, and power dissipation.',
  'Safety-critical robotics and autonomous manufacturing cells necessitate deterministic real-time digital twin architectures capable of rapid disturbance rejection and in-situ parameter estimation.',
  'Prognostics and health management of distributed energy storage systems require hybrid physics-informed machine learning estimators operating under severe embedded memory limits.',
  'Subsea and offshore marine equipment operating in hazardous environments rely on autonomous digital twins to predict mechanical degradation before physical inspection is feasible.',
];

const OBJECTIVE_TEMPLATES = [
  'In this study, we propose, implement, and benchmark an edge-native digital twin framework running directly on dual-core microcontrollers to deliver verifiable microsecond-scale state updates.',
  'This paper presents the formal design and embedded validation of an adaptive physical-analytical digital twin deployed on resource-constrained microcontrollers for real-time asset monitoring.',
  'Here, we investigate a decoupled dual-core execution model that partitions high-bandwidth dynamic differential equations from asynchronous network telemetry in industrial IoT nodes.',
  'We develop a compact, hardware-accelerated digital twin pipeline targeting modern crossover embedded processors to provide robust multi-physics state estimation.',
  'The primary objective of this work is to demonstrate that high-order physical observers can be implemented directly on standard commercial microcontrollers without external accelerators.',
  'We investigate the integration of reduced-order surrogate modelling with recursive parameter estimation for low-power edge devices operating in harsh industrial environments.',
  'This research focuses on eliminating cloud-induced transmission latency by embedding deterministic observer algorithms directly into field-level programmable automation controllers.',
  'We formulate an embedded digital twin architecture that combines square-root filtering with lightweight neural compensation to achieve sub-millisecond control convergence.',
];

const METHOD_TEMPLATES = [
  'The observer incorporates a reduced-order lumped-parameter model coupled with a continuous-discrete extended Kalman filter executed using fixed-point arithmetic to guarantee numerical stability. High-frequency sensor samples are processed through hardware direct memory access (DMA) buffers to eliminate processor preemption overhead.',
  'A physics-informed state-space model is linearized in real time using automated Jacobian factorization and evaluated concurrently across dual processor cores over shared SRAM mailboxes. Numerical drift is suppressed using unit upper triangular diagonal matrix factorization.',
  'The algorithmic pipeline employs an unscented transformation with scaled symmetric sampling to estimate nonlinear state distributions under variable operating temperatures. Asynchronous parameter updates are buffered and scheduled during non-critical processor intervals.',
  'We synthesize a multi-rate observer architecture wherein electromagnetic flux vectors are evaluated at 20 kHz while slower thermal diffusion equations update at 100 Hz. Task synchronization is coordinated via zero-overhead hardware semaphores.',
  'A discrete-time sliding-mode observer is augmented with online recursive least-squares resistance estimation to track core temperature and stator winding degradation simultaneously. Computation routines are optimized using SIMD floating-point intrinsics.',
  'The mathematical model couples electro-thermal differential equations with an adaptive surrogate network trained offline to emulate magnetic saturation phenomena. Runtime inference executes in deterministic time blocks on the primary processing core.',
  'We formulate a square-root information filter operating on synchronized multi-channel current and voltage telemetry streams. A hardware-accelerated matrix inversion engine prevents numerical divergence during severe load disturbances.',
  'The software architecture employs a partitioned real-time operating system kernel isolating deterministic observer loops from high-level communication protocol stacks over an internal hardware bus bridge.',
];

const EXPERIMENTAL_TEMPLATES = [
  'Experimental benchmarking was conducted on a calibrated 3.7 kW motor dynamometer testbed under dynamic step loads ranging from 10% to 120% of rated capacity. In-situ thermal imaging and calibrated Hall-effect current probes provided ground-truth physical telemetry.',
  'The proposed architecture was validated across a 30-day continuous endurance trial in an environmental thermal chamber held at 45 degrees Celsius ambient. High-speed bus analyzers verified network synchronization and timestamp accuracy.',
  'Hardware evaluations were performed on an industrial test bench equipped with high-resolution optical shaft encoders and multi-axis accelerometers. Measured observer states were contrasted against an offline 50th-order finite element simulation baseline.',
  'Empirical tests were executed on a scaled automated assembly line featuring brushless servomotors and pneumatic end-effectors subject to cyclic mechanical shocks. Sensor streams were sampled synchronously at 25 kHz.',
  'The system was subjected to deliberate electrical unbalance and transient voltage sag conditions on a dedicated industrial grid simulator. Diagnostic outputs were captured and analyzed across 500 consecutive fault injection cycles.',
  'Validation trials were carried out on a high-pressure subsea pump flow loop instrumented with dynamic pressure transducers and vibration sensors. Telemetry was recorded across varying fluid viscosities and flow rates.',
  'The prototype was deployed onto an autonomous mobile robot chassis operating in an indoor logistics warehouse environment. Battery telemetry and motor currents were logged over 48 hours of continuous autonomous transit.',
  'Testing was conducted on a dual-axis CNC milling machine executing aggressive contouring cuts across aluminium workpieces. Cutting force estimates from the twin were verified against a multi-component piezoelectric dynamometer.',
];

const RESULTS_TEMPLATES = [
  'Experimental results demonstrate an execution latency of 118 microseconds per cycle, maintaining processor load below 48% while achieving a torque estimation root-mean-square error of 1.35%.',
  'The embedded twin achieved an overall state tracking accuracy of 98.6% with a worst-case execution time of 142 microseconds, ensuring reliable real-time execution well within the 250 microsecond control limit.',
  'Quantitative measurements verify that dynamic temperature estimates track embedded sensor telemetry within 1.6 degrees Celsius over a 120-minute continuous full-load test, with zero numerical instability.',
  'In-situ profiler metrics confirm that the full filter iteration completes in 126 microseconds, yielding an average state estimation error of 1.48% across varied transient loading profiles.',
  'Across 1,000,000 consecutive test cycles, the observer maintained absolute synchronization jitter within 1.2 microseconds and reduced mechanical vibration estimation errors by 22.4% relative to cloud baselines.',
  'The edge architecture reduced state estimation latency from 45 milliseconds to 134 microseconds compared to a remote cloud implementation, preventing inverter overcurrent tripping during emergency load sheds.',
  'Benchmarking confirms that the dual-core implementation consumes less than 410 milliwatts of electrical power while delivering continuous, deterministic parameter identification with 99.1% fidelity.',
  'The deployed model achieved a normalized root-mean-square error of 1.28% in predicting rotor flux linkage angles, enabling seamless closed-loop field-oriented torque regulation under extreme transients.',
];

const CONCLUSION_TEMPLATES = [
  'These findings demonstrate that high-fidelity digital twins can be deployed directly onto cost-effective embedded silicon, paving the way for next-generation intelligent self-monitoring industrial systems.',
  'The results establish the viability of edge-native digital twins for mission-critical automation, eliminating cloud latency bottlenecks while providing verifiable safety and determinism.',
  'In conclusion, the proposed methodology bridges the gap between theoretical cyber-physical models and practical embedded microcontroller deployment in smart manufacturing environments.',
  'This work confirms that deterministic physics-based observer architectures represent an efficient, scalable solution for edge-level condition monitoring and autonomous fault prevention.',
  'The demonstrated implementation offers a reproducible blueprint for integrating embedded digital twins into cost-sensitive industrial drives and cyber-physical infrastructure.',
  'Overall, this research highlights the advantages of on-device analytical state estimation, delivering enhanced resilience, data privacy, and deterministic microsecond-scale control.',
  'The developed framework provides a robust foundation for future autonomous drive systems requiring embedded intelligence without reliance on external compute clusters.',
  'Our findings confirm that dual-core crossover processors can execute rigorous multi-physics models in real time, significantly advancing edge-level predictive maintenance capabilities.',
];

const TOPICS = [
  'Induction Motor Rotor Fault Diagnosis',
  'Lithium-Ion Battery Degradation Prognostics',
  'Collaborative Edge Robotics for Micro-Assembly',
  'Greenhouse Microclimate Closed-Loop Control',
  'Photovoltaic Inverter Thermal Stress Monitoring',
  'Wind Turbine Pitch Actuator Predictive Maintenance',
  'CNC Milling Cutter Vibration Damping',
  'Additive Manufacturing Powder Bed Inspection',
  'Automotive Powertrain Dual-Clutch Estimation',
  'Smart Water Distribution Pipeline Leak Detection',
  'Subsea ROV Thruster Cavitation Monitoring',
  'Bioreactor Dissolved Oxygen Regulation',
  'Railway Wheel-Flat Dynamics Observer',
  'Smart Grid Distribution Transformer Telemetry',
];

const METHODS = [
  'Physics-Informed Neural Network',
  'Extended Kalman Filter Observer',
  'Unscented Kalman Filter with Parameter Estimation',
  'Nonlinear Model Predictive Control',
  'Recursive Bayesian State Estimator',
  'Deep Reinforcement Learning Agent',
  'Surrogate Reduced-Order Model',
  'Spectral Finite Element Model',
];

const TARGETS = [
  'STM32H743 Dual-Core MCU',
  'ESP32-S3 Edge Processor',
  'NXP i.MX RT1170 Crossover MCU',
  'Raspberry Pi Compute Module 4',
  'TI TMS320F28379D Delfino DSP',
  'Xilinx Zynq-7000 SoC FPGA',
  'Nordic nRF5340 Dual-Core BLE',
];

const VENUES = [
  'IEEE Trans. Ind. Inform.',
  'IEEE Internet of Things J.',
  'ACM Trans. Cyber-Phys. Syst.',
  'Elsevier Comput. Ind.',
  'IEEE Trans. Ind. Electron.',
  'Springer J. Ambient Intell.',
  'Elsevier J. Syst. Archit.',
  'IEEE Embedded Syst. Lett.',
];

const FIRST_NAMES = [
  'Ada', 'Charles', 'Alan', 'Claude', 'Grace', 'John', 'Margaret', 'Donald',
  'Barbara', 'Leslie', 'Tim', 'Radia', 'Edsger', 'Dennis', 'Ken', 'Bjarne',
];

const LAST_NAMES = [
  'Lovelace', 'Babbage', 'Turing', 'Shannon', 'Hopper', 'von Neumann',
  'Hamilton', 'Knuth', 'Liskov', 'Lamport', 'Berners-Lee', 'Perlman',
  'Dijkstra', 'Ritchie', 'Thompson', 'Stroustrup',
];

export function buildAbstract(i: number): string {
  const bg = BACKGROUND_TEMPLATES[(i * 3) % BACKGROUND_TEMPLATES.length]!;
  const obj = OBJECTIVE_TEMPLATES[(i * 5) % OBJECTIVE_TEMPLATES.length]!;
  const meth = METHOD_TEMPLATES[(i * 7) % METHOD_TEMPLATES.length]!;
  const exp = EXPERIMENTAL_TEMPLATES[(i * 11) % EXPERIMENTAL_TEMPLATES.length]!;
  const res = RESULTS_TEMPLATES[(i * 13) % RESULTS_TEMPLATES.length]!;
  const conc = CONCLUSION_TEMPLATES[(i * 17) % CONCLUSION_TEMPLATES.length]!;
  return `Background: ${bg} Objective: ${obj} Methodology: ${meth} Experimental Setup: ${exp} Quantitative Results: ${res} Conclusion: ${conc}`;
}

export function generate520RecordsCsv(): string {
  const lines: string[] = [
    'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
  ];

  // Record 1: Exact greenhouse edge digital twin matching 10.1016_j.compag.2025.401.txt
  lines.push(
    [
      '"Lovelace, A., Babbage, C., & Turing, A."',
      '"Edge Digital Twin for Autonomous Greenhouse Microclimate Actuation"',
      '2025',
      '"Computers and Electronics in Agriculture"',
      '"10.1016/j.compag.2025.401"',
      `"${REALISTIC_SAMPLE_ABSTRACT.replace(/"/g, '""')}"`,
      '"digital twin; edge; greenhouse; actuation; embedded"',
      '"microclimate; control; stm32; closed-loop"',
      '"Article"',
      '"2-s2.0-401"',
      '"12"',
    ].join(',')
  );

  // Record 2: Irrigation twin matching 10.1016.biosystemseng.2025.402
  const abstract2 =
    'Background: Robotic irrigation systems require closed-loop soil moisture and evaporation models to optimize water utilization in commercial agriculture. Objective: We evaluate an empirical edge digital twin architecture deployed on an embedded gateway coupled to LoRaWAN soil moisture probes and solenoid actuators. Methodology: State synchronization occurs every 2 seconds using a recursive parameter estimator that compensates for soil hydraulic hysteresis and ambient solar flux. Experimental Setup: Evaluation was performed across four distinct agricultural zones over a 45-day operational harvest season. Quantitative Results: Quantitative benchmarks confirm an 18.4% reduction in total water volume while maintaining crop canopy temperature within 0.8 degrees Celsius of optimal setpoints. State estimation latency averaged 12 milliseconds across all wireless sensor nodes. Conclusion: The findings confirm the effectiveness of bidirectional embedded digital twins for precision agriculture without continuous cloud reliance.';

  lines.push(
    [
      '"Babbage, C., Lovelace, A., & Shannon, C."',
      '"Bidirectional Digital Twin for Robotic Drip Irrigation Scheduling"',
      '2025',
      '"Biosystems Engineering"',
      '"10.1016/j.biosystemseng.2025.402"',
      `"${abstract2.replace(/"/g, '""')}"`,
      '"digital twin; irrigation; soil; robotics; precision agriculture"',
      '"actuation; moisture; lorawan; telemetry"',
      '"Article"',
      '"2-s2.0-402"',
      '"8"',
    ].join(',')
  );

  for (let i = 3; i <= 520; i++) {
    const topic = TOPICS[(i * 3) % TOPICS.length]!;
    const method = METHODS[(i * 5) % METHODS.length]!;
    const target = TARGETS[(i * 7) % TARGETS.length]!;
    const venue = VENUES[(i * 2) % VENUES.length]!;
    const year = 2020 + (i % 6);
    const fn1 = FIRST_NAMES[(i * 2) % FIRST_NAMES.length]!;
    const ln1 = LAST_NAMES[(i * 3) % LAST_NAMES.length]!;
    const fn2 = FIRST_NAMES[(i * 5) % FIRST_NAMES.length]!;
    const ln2 = LAST_NAMES[(i * 7) % LAST_NAMES.length]!;
    const authors = `"${ln1}, ${fn1.charAt(0)}., & ${ln2}, ${fn2.charAt(0)}."`;
    const title = `"Real-time ${topic} using an on-device ${method} deployed on ${target} with edge synchronization"`;
    const doi = `"10.1016/j.compind.${year}.${100000 + i}"`;
    const abstract = `"${buildAbstract(i).replace(/"/g, '""')}"`;
    const authorKw = `"digital twin; ${target}; edge computing; ${method}"`;
    const indexKw = `"predictive maintenance; embedded systems; ${topic}"`;
    const docType = i % 8 === 0 ? '"Conference Paper"' : '"Article"';
    const eid = `"2-s2.0-${100000 + i}"`;
    const citedBy = `"${(i * 7) % 45}"`;

    lines.push(
      [
        authors,
        title,
        String(year),
        `"${venue}"`,
        doi,
        abstract,
        authorKw,
        indexKw,
        docType,
        eid,
        citedBy,
      ].join(',')
    );
  }

  return lines.join('\n');
}
