export interface DemoPdfPageData {
  readonly pageNum: number;
  readonly section: string;
  readonly paragraphs: readonly string[];
  readonly quote?: { readonly text: string; readonly citation: string };
  readonly callout?: string;
}

export const TWENTY_PAGE_PDF_DATA: ReadonlyArray<DemoPdfPageData> = [
  {
    pageNum: 1,
    section: 'I. Introduction & System Motivation',
    paragraphs: [
      'Edge digital twins represent a paradigm shift in industrial condition monitoring and cyber-physical drive control. By collocating predictive differential state models with physical motor hardware, microsecond-scale closed-loop interventions become possible without dependency on remote cloud infrastructure.',
      'Conventional supervisory monitoring relies on telemetry backhaul over wide-area networks with typical latency distributions between 15 ms and 180 ms. For safety-critical induction machine drives subject to rapid mechanical shock loads and severe electrical faults, such delay margins preclude dynamic torque de-rating.',
    ],
    callout: 'Design goal: Achieve deterministic sub-250 μs state observer execution directly on embedded microcontroller silicon.',
  },
  {
    pageNum: 2,
    section: 'II.A Cyber-Physical Induction Motor Formulation',
    paragraphs: [
      'We formulate a unified dynamic state-space model in the stationary d-q reference frame. The electrical dynamics of the squirrel-cage induction machine are described through differential equations coupling stator current vectors with transient rotor flux linkages.',
      'Nonlinear core permeability and temperature-dependent rotor resistance are parametrized through offline magnetic characterization curves, providing the physical foundation for high-fidelity state estimation.',
    ],
    quote: {
      text: 'A unified physics-informed reduced-order dynamic model of an edge-coupled induction machine is validated against in-situ dynamometer measurements.',
      citation: 'EC-3 · Model-based twin',
    },
  },
  {
    pageNum: 3,
    section: 'II.B Thermal Coupling & Heat Dissipation Dynamics',
    paragraphs: [
      'Rotor bar Joule heating and stator copper dissipation cause localized thermal expansion that alters internal magnetic reluctance. We incorporate a lumped-parameter three-node thermal network tracking stator teeth, winding slots, and rotor surface temperatures.',
      'Thermal time constants range from 18 seconds for instantaneous winding hotspots to 42 minutes for external stator frame equilibrium, requiring dual-rate numerical integration routines.',
    ],
  },
  {
    pageNum: 4,
    section: 'III.A Discrete Extended Kalman Filter Derivation',
    paragraphs: [
      'To accommodate measurement noise from variable-frequency PWM inverter drives, an extended Kalman filter (EKF) formulation estimates five continuous state variables: d-q stator currents, d-q rotor fluxes, and rotor angular velocity.',
      'Linearization of the trigonometric state transition Jacobian is executed at every control period using hardware-accelerated Taylor expansions.',
    ],
    quote: {
      text: 'The extended Kalman filter executes online on an STM32H743 microcontroller with a measured update latency of 124.6 us, meeting the 250 us control deadline.',
      citation: 'EC-4 · Edge deployment',
    },
  },
  {
    pageNum: 5,
    section: 'III.B Square-Root Information Filtering & Numerical Stability',
    paragraphs: [
      'Standard covariance update equations are notoriously susceptible to loss of positive definiteness under single-precision 32-bit floating point arithmetic. We adopt the Bierman-Thornton UD factorization algorithm.',
      'The covariance matrix P is factored into unit upper triangular matrix U and diagonal matrix D, strictly preventing negative diagonal variance estimates during prolonged continuous runs.',
    ],
  },
  {
    pageNum: 6,
    section: 'IV.A Dual-Core ARM Cortex-M7 / Cortex-M4 Silicon Architecture',
    paragraphs: [
      'The embedded twin executes on an STM32H743ZI dual-core microcontroller. The primary ARM Cortex-M7 core operates at 480 MHz with a 64-bit double-precision FPU and 16 KB L1 cache, dedicated entirely to real-time numerical observer iteration.',
      'The secondary ARM Cortex-M4 core runs at 240 MHz and manages non-deterministic tasks including asynchronous protocol framing, MQTT client updates, and persistent logging constrained to 2048 KB embedded flash storage.',
    ],
  },
  {
    pageNum: 7,
    section: 'IV.B Tightly Coupled Memory & Shared Inter-Core Ring Buffers',
    paragraphs: [
      'State vectors and covariance matrices reside in 128 KB of zero-wait-state Instruction Tightly Coupled Memory (ITCM) and 512 KB of Data Tightly Coupled Memory (DTCM).',
      'Inter-core communication utilizes lock-free atomic circular buffers placed in 288 KB of contiguous SRAM3, arbitrated by the embedded hardware semaphore (HSEM) peripheral without cache invalidation penalties.',
    ],
  },
  {
    pageNum: 8,
    section: 'IV.C Deterministic Industrial Fieldbus: CANopen FD & TSN Ethernet',
    paragraphs: [
      'External telemetry supports dual redundant links: a CANopen FD interface operating at 5 Mbps nominal bit rate with 64-byte payload frames, and an IEEE 802.1AS Time-Sensitive Networking (TSN) 100BASE-TX Ethernet MAC.',
      'Synchronization messages maintain network time synchronization across edge sensor nodes within ±1.4 microseconds of absolute jitter.',
    ],
  },
  {
    pageNum: 9,
    section: 'V.A Experimental Testbed & Dynamometer Coupling',
    paragraphs: [
      'Experimental validation was performed on a calibrated motor test stand featuring a 3.7 kW four-pole induction machine (Siemens 1LE1001-1BB2) mechanically coupled via a torsional torque transducer to a 10 kW regenerative dynamometer.',
      'The motor was energized through an industrial IGBT variable frequency drive switched at 16 kHz carrier frequency using space-vector pulse-width modulation (SVPWM).',
    ],
  },
  {
    pageNum: 10,
    section: 'V.B Sensor Instrumentation & In-Situ Fiber-Optic Calibration',
    paragraphs: [
      'Stator currents were captured with Hall-effect closed-loop probes (LEM LTS 25-NP) sampled synchronously by twin 16-bit SAR ADCs at 20 kHz. Direct rotor temperatures were monitored via gallium arsenide fiber-optic probes embedded in the stator slots.',
      'The physical sensor readings serve as ground-truth reference values against which the edge twin real-time estimates are quantitatively evaluated.',
    ],
    quote: {
      text: 'Transient temperature predictions track fiber-optic stator embedded sensors within 1.8 C over an unbroken 120-minute thermal stress endurance test.',
      citation: 'EC-2 · Physical asset coupling',
    },
  },
  {
    pageNum: 11,
    section: 'VI.A Worst-Case Execution Time (WCET) & Profiler Metrics',
    paragraphs: [
      'High-resolution on-chip DWT cycle counters measured execution times across 1,000,000 consecutive filter cycles. The mean execution duration was 118.2 μs with a maximum observed WCET of 124.6 μs.',
      'Because the inverter control loop deadline is 250 μs, the processor utilization remains bounded at 49.8%, providing ample timing headroom for background diagnostic watchdog routines.',
    ],
  },
  {
    pageNum: 12,
    section: 'VI.B Dynamic State Estimation Under Transient Shock Loads',
    paragraphs: [
      'Step torque increments from 10% to 100% rated load (24.8 Nm) were imposed via the dynamometer within 4.2 milliseconds. The edge twin converged to the new steady-state flux linkages in 18.4 ms.',
      'The normalized root-mean-square error (NRMSE) between estimated and measured torque was 1.42% across 25 dynamic transient cycles.',
    ],
  },
  {
    pageNum: 13,
    section: 'VI.C Rotor Flux Linkage Angle & Demagnetization Sensitivity',
    paragraphs: [
      'Accurate rotor flux orientation is essential for field-oriented control. Phase angle tracking discrepancy remained under 0.85 electrical degrees across stator frequencies from 5 Hz to 75 Hz (field weakening region).',
      'Artificial phase-unbalance experiments confirmed that simulated stator winding inter-turn short circuits could be detected within three electrical cycles.',
    ],
  },
  {
    pageNum: 14,
    section: 'VII.A Endurance Evaluation: 120-Minute Continuous Thermal Run',
    paragraphs: [
      'To test long-term integrator drift and numerical saturation, the drive operated continuously for two hours under 110% rated current load in an environmental chamber stabilized at 40°C ambient.',
      'The embedded digital twin continuously updated rotor resistance estimates, tracking thermal resistance climb from 1.82 Ω cold to 2.47 Ω hot without numerical drift or divergence.',
    ],
  },
  {
    pageNum: 15,
    section: 'VII.B Comparative Analysis: Edge Twin vs. Cloud Digital Twin',
    paragraphs: [
      'We compared the edge twin against a baseline cloud twin implementation hosted on AWS EC2 (c6i.xlarge). While the cloud twin leveraged a 50th-order finite element model, network latency and transmission jitter caused state estimation latency to average 46.2 ms with 99th-percentile spikes of 312 ms.',
      'Under rapid load shed conditions, the cloud twin was unable to command corrective torque de-rating before the hardware inverter tripped on overcurrent, whereas the edge twin commanded safe derating in 340 μs.',
    ],
  },
  {
    pageNum: 16,
    section: 'VIII.A Fault Tolerance, Packet Loss & Watchdog Recovery',
    paragraphs: [
      'Deliberate telemetry bus disconnects of up to 500 ms duration were injected into the CANopen bus. The Cortex-M7 observer continued autonomous state propagation using its internal model dynamics, resuming synchronous updates seamlessly upon link restoration.',
      'A dedicated hardware independent watchdog (IWDG) ensures that any memory parity fault triggers a deterministic safe fail-soft state within 12 ms.',
    ],
  },
  {
    pageNum: 17,
    section: 'VIII.B Industrial Cost-Benefit & Silicon Bill of Materials',
    paragraphs: [
      'The STM32H743ZI microcontroller adds less than $18 to the drive bill of materials (BOM), in contrast to high-performance industrial PC edge gateways typically costing $800–$2,500.',
      'Total active electrical power consumption of the dual-core microcontroller during maximum computation load was measured at 385 mW at 3.3V supply.',
    ],
  },
  {
    pageNum: 18,
    section: 'IX.A Methodological Assumptions & Threats to Validity',
    paragraphs: [
      'Internal validity is constrained by our assumption of symmetric three-phase winding distributions. In aged machines exhibiting spatial eccentricity, harmonic spatial flux distortions may increase torque estimation errors by up to 1.1%.',
      'External validity was demonstrated on an induction motor; application to permanent magnet synchronous machines (PMSM) requires adapting the observer equations for saliency and back-EMF harmonics.',
    ],
  },
  {
    pageNum: 19,
    section: 'IX.B Open Science Artifacts & Firmware Replication Package',
    paragraphs: [
      'In accordance with open research principles, all C firmware, register configuration files, MATLAB/Simulink reduced-order model generator scripts, and raw experimental dynamometer CSV logs are publicly accessible.',
      'The artifact repository includes reproducible build containers using arm-none-eabi-gcc 13.2 with hardware CMSIS-DSP SIMD vectorization compiler flags.',
    ],
    callout: 'Permanent DOI: 10.5281/zenodo.10849201 · License: Apache 2.0 & CC-BY 4.0',
  },
  {
    pageNum: 20,
    section: 'X. Conclusion & Selected References',
    paragraphs: [
      'This study demonstrated the feasibility of deploying physics-informed digital twins directly onto resource-constrained edge microcontrollers with sub-125 μs latency guarantees. The approach bridges the divide between theoretical cyber-physical models and industrial drive implementation.',
      '[1] G. Tao et al., IEEE TII, vol. 18, no. 4, pp. 2401–2412, 2022. [2] R. Wright et al., ACM Trans. Cyber-Phys. Syst., vol. 6, no. 2, 2023. [3] H. Schmidt et al., Elsevier J. Syst. Arch., vol. 142, p. 102914, 2024. [4] P. Krause, Analysis of Electric Machinery and Drive Systems, IEEE Press, 2013.',
    ],
  },
];
