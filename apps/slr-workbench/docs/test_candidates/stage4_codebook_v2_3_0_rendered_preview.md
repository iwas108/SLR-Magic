Unit of analysis: One study = one deployed twin system. A system may run on several edge devices or in several configurations; record all of them where a field allows items (hardware_units, runtime_measurements, models) and mark the configuration the authors present as deployed. If two included reports describe the same system and experiments, the reviewer links them before Stage 3 and Stage 4, and only the most complete report is coded (D23).

Global rules:
- Code only what was built and tested in this paper. Exclude related work, future work and planned extensions.
- NR = searched and not found. NA = the field does not apply (only where the codebook allows NA). Never leave a field empty.
- OTHER requires other_text (1-5 words). Prefer an existing code when its definition fits.
- Every code and every item must cite at least one evidence item (verbatim quote + location). NR and NA need no evidence.
- Do not compute, convert or infer values. Derived variables (R/M/N status, lowest edge tier, agricultural label, flags) are computed by software from the coded items.
- Specifications are not measurements: processor, clock, RAM or flash size, rated power and datasheet values describe the device and go to hardware_units.spec_verbatim, never to runtime_measurements (D14).
- Give every hardware unit an id (H1, H2, ...) and link measurements and models to it with device_ref (D15).
- Code the twin: perception, detection or classification components that only feed the twin are not the twin's model (D12, D20).
- If the paper says that values or details are in supplementary material that is not part of the attached PDF, code what the PDF contains and set needs_review=true with a note naming what is in the supplement. Do not guess the missing values.
- Set needs_review=true and confidence=LOW when the text is ambiguous.

1. twin_label [A. Scope] - How do the authors frame the system? (choose exactly one code)
   - DT_SELF: Self-labelled digital twin. The authors call their system a digital twin (or digital replica / virtual twin).
   - DT_FUNCTIONAL: Functional twin, not labelled. Not called a digital twin, but a model of the physical asset is synchronised with live data from the asset and used during operation for forecasting, unmeasured-state estimation, model-based diagnosis or RUL, or model-based control (D1, D9).
   Rule: Code from the methods, not the title alone.
   Rule: A 'digital model' used only offline, without live data from the asset, is not DT_FUNCTIONAL; flag needs_review.

2. domain [A. Scope] - In which application domain(s) is the system deployed or tested? (choose one or more codes)
   - MANUF: Manufacturing / machining / robotics. Production machines, CNC, industrial robots, process plants.
   - ENERGY: Energy and power systems. Grids, converters, batteries, PV plants, motors and drives as power assets.
   - MOBILITY: Automotive, rail and vehicles. On-board vehicle, EV, rail, ship systems.
   - AERO: Aerospace and UAV. Aircraft, satellites, drones (non-agricultural use).
   - CITY: Traffic, buildings and smart city. Traffic control, building HVAC, urban infrastructure.
   - CIVIL: Structural health and civil infrastructure. Bridges, structures, pipelines, water networks.
   - AGRI_CEA: Agriculture - controlled environment. Greenhouse, polyhouse, vertical farm, plant factory, hydroponic or aquaponic system.
   - AGRI_OTHER: Agriculture - other. Open-field crops, livestock, agricultural machinery or UAV used for agriculture.
   - HEALTH: Healthcare and biomedical. Should normally have been excluded at screening (EC-2); flag needs_review.
   - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   Rule: Code the domain of the physical asset, not the authors' motivating examples.
   Rule: Several codes only if the same system is tested in several domains.
   Rule: A lab plant built only to test the method (e.g. a chaotic circuit, a generic motor rig) is coded by the asset it represents if the authors name one; otherwise OTHER with other_text 'lab benchmark plant'.

3. hardware_units [B. Hardware] - List every physical computing device used in the reported experiments, each once, with an id. (list items; status CODED or NR)
   Item field unit_id (text): H1, H2, ... in order of first mention. Referenced by device_ref in runtime_measurements, physical_footprint and models.
   Item field model_verbatim (text): Device name exactly as written, e.g. 'Raspberry Pi 4 Model B (4 GB)'. 'NR' if only the class is given. Identical devices in the same role are one item; add the number if given, e.g. '3 x ESP32'.
   Item field spec_verbatim (text): Processor, clock, RAM/flash and similar specifications exactly as written, e.g. 'ARM Cortex-M7 at 216 MHz, 512 KB SRAM'; empty if none. Specifications are never runtime measurements.
   Item field cost_verbatim (text): Price of the device exactly as written (e.g. 'USD 35', 'about 50 EUR'); empty if not stated. Do not look up prices.
   Item field tier (single_choice)
     - MCU: Microcontroller. Bare-metal or RTOS, no full OS; e.g. STM32, ESP32, Arduino, nRF52, MSP430, TI C2000 DSP. Flight controllers with an MCU (e.g. Pixhawk) are MCU.
     - FPGA_SOC: FPGA / programmable SoC. FPGA or SoC with programmable logic; e.g. Zynq, Cyclone, MAX 10. NI sbRIO/myRIO/cRIO are FPGA_SOC.
     - SBC: Single-board computer. Linux-capable board without a dedicated AI accelerator; e.g. Raspberry Pi, BeagleBone, Orange Pi.
     - EMBEDDED_OBC: Embedded on-board computer / ECU. Embedded computer built into a vehicle, robot or machine (ECU, on-board computer) whose processor class is not reported. If the processor class is reported, use that tier instead.
     - MOBILE: Smartphone / tablet. Consumer mobile SoC.
     - ACCEL: Embedded AI accelerator module. Embedded board or module with GPU/NPU/TPU; e.g. Jetson, Coral, Hailo, Kendryte K210.
     - IPC_PLC: Industrial PC / PLC / industrial edge device. PLCs, DIN-rail or cabinet controllers, fanless box industrial PCs and industrial edge devices; e.g. Siemens SIMATIC (incl. IPC/NANOBOX), Beckhoff CX, Siemens Industrial Edge. Edge hardware (D7).
     - EDGE_SERVER: PC / laptop / workstation / server (not edge hardware). Laptop, desktop PC, workstation, rack/tower/GPU server, also when called an 'edge server' or placed on site (D7). A fanless industrial PC is IPC_PLC, not this.
     - RT_SIM: Real-time simulator. OPAL-RT, dSPACE, Typhoon HIL, RTDS, Speedgoat and similar lab real-time simulators (D11). Not edge hardware.
     - CLOUD: Cloud / remote data centre. Remote server or cloud service.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field role (single_choice)
     - TWIN_HOST: Runs (part of) the twin's model. Executes the twin's model during operation: forecasting, state estimation, model-based diagnosis/RUL or model-based control (e.g. the prediction model of an MPC).
     - PLANT_EMULATOR: Emulates the physical plant. Simulates the asset or part of it in real time (HIL). Typical for RT_SIM.
     - NON_TWIN_COMPUTE: Other computation, not the twin. Runs perception, classification, a separate controller (e.g. PID), a dashboard or application logic, but not the twin's model (D12).
     - GATEWAY: Gateway / data relay only. Forwards or pre-processes data; does not run the twin's model.
     - SENSING: Sensing / acquisition only. Reads sensors or drives actuators; no twin computation.
     - TRAINING_ONLY: Training / development only. Used only to train, compile or program models, not during operation.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Ghost hardware ban: a device mentioned only in related work, future work, or as data source of a public dataset is not listed.
   Rule: List each device once. If a device has several roles, choose the first that applies: TWIN_HOST > PLANT_EMULATOR > NON_TWIN_COMPUTE > GATEWAY > SENSING > TRAINING_ONLY.
   Rule: Code the tier from the device, not from what the authors call it: an 'edge server' that is a PC or rack server is EDGE_SERVER; a Jetson is ACCEL even when called a 'server'.
   Rule: A real-time simulator that hosts part of the twin is TWIN_HOST with tier RT_SIM; it is still not edge hardware (D11).
   Rule: Sensors and actuators are listed only if they execute part of the twin's model.
   Rule: A device that runs only SUPPORTING models (perception, feature extraction), a dashboard or a separate controller is NON_TWIN_COMPUTE, not TWIN_HOST; measurements on it are measured_on HOST (D32).

4. topology [B. Hardware] - Where does the twin's computation run across the edge-cloud continuum during operation? (choose exactly one code)
   - EDGE_ONLY: Edge only. All twin computation on devices at the asset; no fog or cloud in the operational loop.
   - EDGE_FOG: Edge + fog/gateway. Split between the edge node and a local gateway or fog server; no cloud.
   - EDGE_CLOUD: Edge + cloud. Split between the edge and a remote cloud (with or without fog).
   - FOG_CENTRED: Fog-centred. Twin runs on a local server/gateway; edge devices only sense or actuate.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Code by where the twin's model runs (units with role TWIN_HOST and models with role DEPLOYED), not by where perception, dashboards, storage or training run.
   Rule: A cloud dashboard that only displays data does not make the topology EDGE_CLOUD.
   Rule: A laptop or PC on site that runs part of the twin counts as fog (EDGE_FOG). A real-time simulator hosting part of the twin also counts as fog.
   Rule: FOG_CENTRED should not occur in included studies (EC-8); if it seems to apply, code it and set needs_review=true.
   Rule: If the paper does not say where any DEPLOYED model of the twin runs, code NR and set needs_review=true (D32).

5. runtime_measurements [C. Runtime evidence] - List every runtime measurement or runtime metric mention for the twin system, one item per device, metric type and configuration. (list items; status CODED or NR)
   Item field dimension (single_choice)
     - LATENCY: Latency / cycle time. Computation time: inference or prediction step, control cycle, state-estimation step, end-to-end loop delay, model loading. Training time is never latency. Transmission time over a link alone is NETWORK.
     - MEMORY: Memory / storage. RAM/SRAM in use, flash or storage used, model or binary size on target, VRAM.
     - ENERGY: Energy / power. Power draw, energy per inference or cycle, supply current, battery life.
     - THERMAL: Device thermal. Die, board or enclosure temperature of the computing device under load. Ambient or plant temperature is NOT device thermal.
     - NETWORK: Network performance. Measured transmission or synchronisation delay over a link, throughput, bandwidth use, packet delivery or loss, jitter. A protocol name alone is not a measurement.
     - COMPUTE_UTIL: Compute utilisation. Measured CPU/GPU/NPU utilisation or load; FPGA resource use. FLOPs, MACs and parameter counts are analytical: code them here with measured_on = SIMULATED.
   Item field metric_type (single_choice): Must belong to the dimension (prefix LAT_, MEM_, EN_, TH_, NET_, CU_).
     - LAT_STEP: Latency: one model step. Time of one inference, prediction, estimation or simulation step of the twin.
     - LAT_CYCLE: Latency: control or update cycle. Sampling period, control-loop or twin-update cycle time actually achieved, or execution time of the whole task per cycle.
     - LAT_E2E: Latency: end-to-end. Delay from sensing to output or actuation across the whole loop; use scope to say whether it stays on one device.
     - LAT_STARTUP: Latency: start-up / loading. Model loading, initialisation or boot time. Reported, but not counted as runtime R (D17).
     - MEM_RAM: Memory: RAM in use. RAM/SRAM/VRAM used at runtime, or peak memory.
     - MEM_STORAGE: Memory: storage / model size. Flash or storage used on the device, measured on it. A model or binary file size from training or conversion is phase TRAINING, measured_on HOST (D32).
     - EN_POWER: Energy: power. Power draw (W, mW).
     - EN_PER_OP: Energy: per operation. Energy per inference, step or cycle (J, mJ, nJ).
     - EN_CURRENT: Energy: current. Supply current (A, mA).
     - EN_BATTERY: Energy: battery life / energy over time. Battery life, or energy over a test period (Wh, mAh).
     - TH_TEMP: Thermal: device temperature. Temperature of the computing device.
     - NET_DELAY: Network: delay. Transmission, round-trip or synchronisation delay over a link.
     - NET_THROUGHPUT: Network: throughput / bandwidth. Data rate, throughput, bandwidth or traffic volume.
     - NET_RELIABILITY: Network: reliability. Packet delivery ratio, packet loss, message loss.
     - NET_JITTER: Network: jitter. Variation of delay.
     - CU_UTIL: Compute: utilisation. CPU/GPU/NPU load in %, or FPGA resource use.
     - CU_FPGA_RES: Compute: FPGA resource use. LUTs, FFs, DSPs, BRAM used by the deployed design (implementation report). Recorded, but not counted as runtime R (D17).
     - CU_OPS: Compute: operation or parameter count. FLOPs, MACs, parameter count (always measured_on = SIMULATED).
     - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words.
   Item field metric_verbatim (text): Metric name as written, e.g. 'average inference time'.
   Item field value (text): Number or range exactly as printed (e.g. '125', '58-60'); no comparison sign (put it in statistic); no uncertainty: for '12.3 ± 0.4' write '12.3' and keep the full text in metric_verbatim (D32); empty if no number.
   Item field unit (text): Unit as printed (e.g. 'µs', 'kB', 'mW'); empty if none.
   Item field statistic (single_choice)
     - NOT_STATED: Single value, statistic not stated. One value without saying whether it is a mean, maximum, etc.
     - MEAN: Mean / average. Mean or average, with or without SD.
     - MEDIAN: Median. Median.
     - MAX: Maximum / worst case. Maximum, peak or worst-case value.
     - MIN: Minimum / best case. Minimum or best-case value.
     - PERCENTILE: Percentile. e.g. p95, p99.
     - RANGE: Range. A range of values (min-max or typical range).
     - UPPER_BOUND: Upper bound. Reported only as below a limit, e.g. '< 100 ms'. Counts as a measured value when measured on the device.
   Item field scope (single_choice)
     - MODEL: Twin computation only. The twin's model alone, e.g. inference time, model energy, model memory.
     - DEVICE: Whole edge device. The whole device or process on one device, e.g. board power, total RAM use, CPU load, a control cycle that reads sensors and writes outputs on the same device.
     - EDGE_LOOP: Across edge devices only. A loop over several edge devices (e.g. sensor MCU to Raspberry Pi to actuator) with no PC, server, cloud or dashboard on the path.
     - END_TO_END: Through a PC, server, cloud or dashboard. A path that includes a non-edge device or service (sensor to cloud, edge to dashboard, 'system response time' through a server).
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field measured_on (single_choice)
     - TARGET: Edge device running the twin. Measured on an edge-tier device that has role TWIN_HOST (device_ref required).
     - HOST: Non-edge or non-twin device. Measured on a PC, laptop, workstation, server, cloud or real-time simulator, or on a device that does not run the twin.
     - SIMULATED: Simulated / estimated. Simulator output, analytical estimate, datasheet value, FLOPs, MACs or parameter count.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field phase (single_choice)
     - RUNTIME: During operation. While the twin runs on the device (inference, control, synchronisation), including tests of the deployed model on the edge device.
     - TRAINING: Training / offline. Training, compilation or model conversion, and benchmarks run on a PC or server.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field device_ref (text): unit_id of the hardware unit the value was measured on (e.g. 'H2'); 'NR' if the paper does not say.
   Item field configuration (text): Short label of the configuration, e.g. 'INT8 on Pi 4', 'final'; empty if only one.
   Item field deployed (boolean): true if this is the configuration the authors present as their deployed system.
   Item field location (text): Section, table or figure, e.g. 'Table IV', 'Section 5.2', 'Fig. 7'; no page numbers. Required when value is filled.
   Rule: One item per device x metric_type x configuration. Several statistics of the same metric (e.g. mean and worst case) are separate items.
   Rule: If more than 5 configurations report the same metric on the same device, record the deployed one plus the lowest and highest as items, and set needs_review=true. At most 30 items in total; prefer deployed configurations and edge devices.
   Rule: Computation time is LATENCY; time to transmit or synchronise over a link is NETWORK; a sensing-to-actuation loop that includes a link is LATENCY with scope EDGE_LOOP or END_TO_END. If the edge device's share of an end-to-end time is also reported, record it as its own item (scope MODEL or DEVICE).
   Rule: Size and mass of the device are not runtime measurements; record them in physical_footprint (D13).
   Rule: Specifications (clock, installed RAM, rated power) are not measurements (D14).
   Rule: Accuracy, error and control quality are not runtime measurements.
   Rule: A value shown only in a chart or plot, without a printed number in the text, a table or a data label, is not copied: leave value empty, give the unit and the figure as location, and say 'read from figure only' in metric_verbatim. Such items count as M, not R.
   Rule: Do not convert units. Do not compute values.
   Rule: Record only values measured or reported for a stated device or platform (D32). A comparison table of candidate algorithms that does not name the platform is not a runtime measurement.
   Rule: Model file size after training or conversion is phase TRAINING, measured_on HOST, also for the deployed version (D32). Only memory or storage measured on the device while the twin runs is TARGET with phase RUNTIME.
   Rule: Values from an FPGA implementation or synthesis report (logic elements, LUTs, registers, multipliers or DSPs, memory bits, BRAM) are always CU_FPGA_RES, never MEM_RAM or MEM_STORAGE (D32).
   Rule: Availability of an external data service (e.g. a weather API outage rate) is not a runtime measurement; it can be a NETWORK barrier (D32).
   Rule: Configured values are not measurements (D32): a sampling, control or update interval the authors set (e.g. 'control interval 10 s') is not LAT_CYCLE unless the paper reports it as achieved on the device.

6. resource_budget [C. Runtime evidence] - Are explicit hardware/network limits stated that the design had to fit (e.g. '256 kB SRAM', '8-byte CAN payload')? (list items; status CODED or NR)
   Item field resource (text): e.g. 'SRAM', 'CAN payload', 'battery capacity'
   Item field limit_value (text)
   Item field unit (text)
   Rule: Only limits the authors say the design had to fit (e.g. 'the model must fit in 256 kB SRAM', '8-byte CAN payload', 'cycle time below 1 ms').
   Rule: Device specifications without such a statement go to hardware_units.spec_verbatim; achieved values go to runtime_measurements.

7. power_source [D. Deployment context] - What powered the edge device(s) running the twin during the reported test? (choose exactly one code)
   - MAINS: Mains / grid / bench supply. Wall power or lab power supply.
   - VEHICLE: Vehicle bus. Power from the vehicle or machine electrical system.
   - BATTERY: Battery. Battery-only during the test.
   - HARVEST: Solar / energy harvesting. PV or other harvesting, with or without storage.
   - MIXED: Mixed. More than one of the above for different nodes.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Code the edge TWIN_HOST device(s), not the monitored plant and not PCs.
   Rule: USB power from a PC or adapter, a bench supply and wall power are MAINS when stated.
   Rule: Do not infer MAINS from 'lab bench' unless a power supply, adapter or wall power is mentioned; otherwise NR.

8. test_setting [D. Deployment context] - Where was the system tested? (choose exactly one code)
   - LAB: Lab bench. Bench or lab rig with real hardware.
   - HIL: Real-time simulator (HIL). The edge hardware running the twin is connected to a plant emulated in real time (real-time simulator).
   - SCALED: Scaled physical testbed. Physical scale model or pilot rig of the asset.
   - FIELD: Field / operational site. Deployed at the real site: factory line, greenhouse, vehicle on road.
   - MIXED: Mixed. Several of the above.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Code where the reported experiments with the edge hardware took place; MIXED if several settings are reported.
   Consistency: physical_twin_type == 'EMULATED' -> test_setting == 'HIL'
   Consistency: test_setting == 'HIL' -> physical_twin_type == 'EMULATED'

9. trial_duration [D. Deployment context] - Longest continuous operation of the deployed twin on its physical counterpart reported. (one measurement)
   Item field value (text)
   Item field unit (text): s, min, h, days, months
   Item field single_run (boolean): true if only a short demonstration run is described
   Item field location (text): Section, table or figure; no page numbers.
   Rule: Count operation of the twin on the edge hardware connected to the physical counterpart. The time span of a dataset, a simulation horizon or a training period is not trial duration.
   Rule: If only the number of runs or test cases is given, value='' and single_run as applicable.
   Rule: If nothing is stated, value='', single_run=false and status NR.

10. physical_twin_type [D. Deployment context] - What is the physical counterpart of the twin in the experiment? (choose exactly one code)
   - REAL: Real asset. The actual machine, plant, crop, or a real lab plant or circuit built for the experiment (e.g. a converter, motor rig, chaotic circuit).
   - SCALED: Scaled / model asset. Laboratory scale model or prototype of a larger asset (e.g. a scaled greenhouse, a model vehicle).
   - PARTLY_EMULATED: Real hardware with emulated inputs. The asset is real hardware, but one source, load or subsystem is emulated (e.g. a real inverter fed by a PV or grid emulator, a load emulator).
   - EMULATED: Emulated plant (real-time HIL). The plant is simulated in real time on a real-time simulator and connected to the edge hardware (HIL).
   - MIXED: Mixed. Several of the above in different experiments.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: HIL rule (D2, D11): EMULATED studies stay in the cohort only if the twin runs on real edge hardware; flagged for the sensitivity analysis.
   Rule: A plant simulated on a PC that is not a real-time simulator should have been excluded (EC-5): code EMULATED and set needs_review=true.

11. physical_footprint [D. Deployment context] - Are the size, mass or enclosure of the edge device(s) running the twin reported? (list items; status CODED or NR)
   Item field kind (single_choice)
     - SIZE: Dimensions. Length, width, height, area or volume of the device or its enclosure.
     - MASS: Mass. Weight or mass of the device or its enclosure.
     - ENCLOSURE: Enclosure only. Housing, cabinet or IP rating mentioned without dimensions or mass.
   Item field value (text): Number as printed; empty for ENCLOSURE.
   Item field unit (text): Unit as printed; empty for ENCLOSURE.
   Item field device_ref (text): unit_id of the hardware unit; 'NR' if unclear.
   Item field location (text): Section, table or figure; no page numbers.
   Rule: Only for devices in hardware_units, preferably TWIN_HOST edge devices; not the plant or the sensors.
   Rule: Physical footprint is not runtime performance and is analysed separately (D13).
   Rule: status NR if nothing is reported.

12. models [E. Prediction and control] - List the model(s) that form the operational twin, the baselines, and any supporting perception models. (list items; status CODED or NR)
   Item field name_verbatim (text): As written, e.g. '2-layer LSTM', 'extended Kalman filter'.
   Item field family (single_choice)
     - PHYSICS: Physics-based / mechanistic. First-principles, FEM, equivalent-circuit, crop or climate process models.
     - ROM: Reduced-order / surrogate (non-NN). POD, ROM, response surfaces, lookup tables derived from physics.
     - ESTIMATOR: State estimator / observer. Kalman filters, observers, particle filters.
     - CLASSICAL_ML: Classical ML. Regression, SVM, tree ensembles, GP, kNN.
     - NN_MLP: Neural network - MLP. Feed-forward networks.
     - NN_CNN: Neural network - CNN. Convolutional networks, incl. TCN.
     - NN_RNN: Neural network - recurrent. RNN, LSTM, GRU.
     - NN_TRANSFORMER: Neural network - attention/transformer. Transformers, attention models.
     - NN_OTHER: Neural network - other. Autoencoders, GNN, PINN without physics core, etc.
     - HYBRID: Hybrid physics + data-driven. Physics model combined with a learned component (PINN, residual learning, grey-box).
     - RL_POLICY: Learned control policy. Reinforcement-learning agent used as the twin's decision model.
     - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   Item field function (single_choice): What this model computes in the reported system (D29).
     - FORECAST: Forecast. Predicts future states or values of the asset (a horizon beyond the current time step), e.g. temperature in 30 min, crop growth, load.
     - STATE_ESTIMATION: State estimation. Estimates current states or parameters that are not measured, with a model of the asset: observers, Kalman filters, model-based soft sensors, parameter identification, or a model run in parallel to compute the asset's expected behaviour. A data-driven model that only extracts traits from images or signals is PERCEPTION (D32).
     - DIAGNOSIS: Model-based diagnosis. Detects or isolates faults from the deviation between the asset and a model of its behaviour (residuals). A classifier that maps signals directly to fault labels is PERCEPTION (D12).
     - PROGNOSIS: Prognosis / remaining useful life. Predicts degradation or remaining useful life.
     - CONTROL: Control decision. Computes control actions or set-points from the model: MPC, model-based optimisation, a learned control policy.
     - PERCEPTION: Perception / pre-processing. Classification, detection, segmentation or feature extraction on raw sensor data (only for role SUPPORTING).
     - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words.
   Item field role (single_choice)
     - DEPLOYED: Final deployed twin model. Part of the twin's model that runs in the reported system.
     - SUPPORTING: Supporting model, not the twin. Perception, detection, classification or pre-processing model that feeds the twin (D12).
     - BASELINE: Baseline / comparison only. Only compared against; not deployed.
   Item field host (single_choice)
     - EDGE: Edge device. Runs on an edge-tier device.
     - FOG: Local PC / gateway / server. Runs on a local PC, laptop, gateway or server.
     - RT_SIM: Real-time simulator. Runs on a lab real-time simulator (D11).
     - CLOUD: Cloud. Runs remotely.
     - NA: Not applicable. Only for role BASELINE that was not run on any device in the study.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field device_ref (text): unit_id of the hardware unit it runs on; 'NR' if unclear.
   Item field model_update (single_choice): Whether and where the model is updated during operation (D30).
     - STATIC: Not updated. Trained, identified or calibrated before deployment and not changed during the reported operation.
     - UPDATED_ON_EDGE: Updated on the edge device. Parameters re-estimated, retrained or adapted on the edge device during operation (online learning, recursive identification).
     - UPDATED_OFF_EDGE: Updated elsewhere. Retrained or recalibrated on a PC, server or cloud during operation and redeployed to the device.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field accuracy_reporting (single_choice): Where the accuracy of this model was reported (D31). Accuracy is recorded, not compared.
     - ON_TARGET: Reported for the model as executed on its device. An accuracy or error value is reported for predictions or estimates produced by this model running on the hardware unit in device_ref (the deployed version, e.g. quantised or pruned), during operation, in an on-device test or in a hardware-in-the-loop test. Where the score was computed does not matter.
     - OFF_TARGET_ONLY: Reported only off the device. Accuracy or error is reported only for a run of the model on another computer, a server, the cloud or in simulation (including offline evaluation of the compressed model), not for the model as executed on the hardware unit in device_ref.
     - NA: Not applicable. Only for role BASELINE.
     - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Item field accuracy_metric_verbatim (text): The accuracy metric(s) and value(s) as written, e.g. 'RMSE 1.76 °C', 'F1 0.93' (D31). Must appear in a cited evidence quote. 'NR' when accuracy_reporting is NR or NA.
   Item field asset_nature (single_choice)
     - PHYSICAL: Physical / technical asset. Machines, circuits, structures, climate of a building.
     - BIOLOGICAL: Biological asset. Crop, plant, animal, microbial process.
     - HYBRID: Both. Couples a biological and a technical system, e.g. crop + greenhouse climate.
   Rule: Software frameworks (TensorFlow Lite, ONNX Runtime) are not models; they go to optimisation.
   Rule: Baselines are listed with role=BASELINE so that analyses can exclude them.
   Rule: If the twin's model runs on several devices (e.g. an observer on the MCU and a simulation on the PC), list one item per device.
   Rule: If one model serves several functions (e.g. a model that both estimates states and forecasts), list it once per function. The prediction model inside an MPC is one item with function CONTROL; a separate estimator that feeds the MPC is its own item with STATE_ESTIMATION.
   Rule: PERCEPTION is used only with role SUPPORTING; a SUPPORTING model is PERCEPTION or OTHER.
   Rule: model_update: recursive estimators that update their state every step (e.g. a Kalman filter) are STATIC unless their model parameters are re-estimated; online parameter identification or retraining is UPDATED_ON_EDGE or UPDATED_OFF_EDGE.
   Rule: accuracy_reporting (D31): accuracy is any agreement between the model's output and an observed or reference value (RMSE, MAE, MAPE, R2, accuracy, precision, recall, F1, estimation, prediction or RUL error). Control quality (tracking error, overshoot, settling time, energy saved) is not accuracy. For a CONTROL model, code the accuracy of its prediction model if reported; otherwise NR.
   Rule: accuracy_reporting: if accuracy is reported both off the device and on the device, code ON_TARGET. Predictions made on the device and scored later on a PC are ON_TARGET. An accuracy drop of the compressed model evaluated only on a PC is OFF_TARGET_ONLY.
   Rule: accuracy_reporting: hardware specifications and vendor claims are not accuracy. Code NA only for role BASELINE; code SUPPORTING and DEPLOYED models with ON_TARGET, OFF_TARGET_ONLY or NR.
   Rule: accuracy_reporting (D32): if the same model runs on several devices, code ON_TARGET only for the item whose device produced the reported accuracy value; the other copies are OFF_TARGET_ONLY or NR.
   Rule: accuracy_reporting (D32): if an accuracy value is reported but the paper does not say which device ran the model for it, code OFF_TARGET_ONLY.
   Rule: Vision and sensor models (D32): a model that turns raw images or signals into features or traits (e.g. fresh weight or leaf area from images) is role SUPPORTING with function PERCEPTION when its output feeds a separate twin model or a monitoring dashboard. Code it DEPLOYED with STATE_ESTIMATION only if it is itself the twin's model and there is no separate one.
   Rule: The authors' wording ('latent states', 'soft sensor', 'estimates the state') does not decide the function. A model that extracts traits or features from images or signals without a model of the asset's dynamics is always SUPPORTING + PERCEPTION (D32).
   Rule: If the paper does not say on which device a model runs, code host NR and leave device_ref empty. Do not infer the host from where the model's output is stored or shown (D32).
   Rule: The prediction model inside any model-based controller (MPC, feedback linearisation, model-based optimisation) is one item with function CONTROL. List it again as FORECAST only if its forecasts are also used on their own, e.g. shown to users (D32).

13. optimisation [E. Prediction and control] - Which techniques were used to fit the model to the edge hardware? (choose one or more codes)
   - QUANT: Quantisation. Reduced numeric precision (INT8, FP16, binary).
   - PRUNE: Pruning / sparsity. Removing weights, neurons or channels.
   - DISTIL: Knowledge distillation. Student-teacher compression.
   - COMPILER: Edge compiler / runtime. TFLite (Micro), TensorRT, ONNX Runtime, STM32Cube.AI, Vitis AI, HLS.
   - LIGHT_ARCH: Lightweight architecture design. Architecture chosen or searched for small size (e.g. reduced layers, NAS, MobileNet).
   - MODEL_REDUCTION: Model-order reduction. ROM/surrogate replacing a heavier physics model for the edge.
   - OFFLOAD: Computation offloading / partitioning. Explicit splitting of the model between devices for resource reasons.
   - NONE: None reported. The paper states or shows no edge-specific optimisation.
   - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   Rule: NONE only when the deployed model is described and no optimisation is mentioned; if the model itself is not described, use NR.
   Rule: Code only optimisation of models that run on an edge device (D32). Choices made for the PC or cloud part do not count.
   Rule: LIGHT_ARCH only when the authors say the architecture was chosen or reduced to fit the edge hardware or to cut the computing resources it needs there; cite that sentence. A small model alone, or reducing model complexity for statistical reasons (information criteria, overfitting), is not LIGHT_ARCH (D32).
   Rule: For NONE, cite the passage that describes the deployed model on the edge device (D32).

14. actuation [E. Prediction and control] - Does the system act on the physical asset? (choose exactly one code)
   - AUTO: Yes - automatic. Twin output drives actuators without human approval.
   - HUMAN: Yes - human approves. Twin recommends; a human confirms each action.
   - ADVISORY: No - advisory / monitoring only. Prediction, monitoring or visualisation only.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: AUTO if the twin's output reaches the actuators without human approval, directly or through a separate controller.

15. control_paradigm [E. Prediction and control] - Which control law governs the actuation? (choose exactly one code)
   - PID: PID / classical feedback. P, PI, PID and variants.
   - MPC: Model predictive control. Optimisation-based receding horizon control.
   - RL: Reinforcement learning. Learned policy acts on the plant.
   - RULE: Rule-based / thresholds / fuzzy. If-then rules, thresholds, fuzzy logic.
   - STATE_FB: State feedback / LQR. Direct state feedback, LQR, pole placement.
   - SMC: Sliding mode / robust nonlinear. Sliding mode and similar nonlinear controllers.
   - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   - NA: Not applicable. Use only when: actuation = ADVISORY.
   Rule: Code the control law that acts on the asset in the reported system, whether it runs inside the twin or in a separate controller fed by the twin's estimates or set-points.
   Rule: MPC whose prediction model is the twin is MPC.
   Consistency: actuation == 'ADVISORY' -> control_paradigm == 'NA'
   Consistency: control_paradigm == 'NA' -> actuation == 'ADVISORY'

16. protocols [F. Data exchange] - Which communication links and protocols are used in operation? (list items; status CODED or NR)
   Item field name_verbatim (text)
   Item field layer (single_choice)
     - LINK: Physical / link. Wi-Fi, Ethernet, 4G/5G, LoRa/LoRaWAN, BLE, Zigbee, CAN, RS-485, UART.
     - TRANSPORT: Network / transport. TCP, UDP, IPv6, VPN.
     - APPLICATION: Application / middleware. MQTT, CoAP, HTTP/REST, OPC UA, DDS, ROS/ROS2, Modbus, WebSocket.

17. data_model [F. Data exchange] - How is the twin's state represented for exchange? (choose exactly one code)
   - ONTOLOGY: Ontology / knowledge graph. OWL, RDF, semantic graphs.
   - AAS: Asset Administration Shell. Industry 4.0 AAS.
   - OPCUA_IM: OPC UA information model. An OPC UA address space/object model is built (not just OPC UA transport).
   - TEXT_SCHEMA: Defined textual schema. JSON/XML with an explicit, documented schema.
   - BINARY_SCHEMA: Binary serialisation schema. Protobuf, CBOR, FlatBuffers with defined messages.
   - RAW: Raw / ad hoc structs. Authors state that raw structs or ad hoc payloads are used.
   - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.

18. barriers [F. Data exchange] - Which deployment barriers or limitations do the authors report for their own system? (choose one or more codes)
   - NETWORK: Network latency / loss / bandwidth. Communication delays, packet loss, limited bandwidth.
   - COMPUTE: Compute or memory limits. Model did not fit, had to be reduced, or ran too slowly.
   - ENERGY: Energy / power limits. Battery life, power budget.
   - THERMAL_ENV: Thermal / environmental stress. Heat, humidity, dust, vibration affecting the hardware.
   - COST: Cost. Hardware, infrastructure or maintenance cost.
   - INTEROP: Interoperability / integration. Integration with legacy systems, heterogeneous protocols.
   - SENSOR: Sensor degradation / data quality. Drift, faults, missing data.
   - MODEL_DRIFT: Model drift / generalisation. Model accuracy degraded, or is expected to degrade, over time or as conditions change in the authors' own deployment. Not: whether the model would work for other crops, sites or systems (D32).
   - SECURITY: Security / privacy. Cybersecurity or data privacy concerns.
   - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Only barriers about the authors' own system, from results/discussion/limitations; generic background statements do not count.
   Rule: Code problems the authors observed in their system or expect to limit its deployment (D32). An observed failure counts even if a fallback handled it (e.g. a forecast service outage).
   Rule: MODEL_DRIFT needs degradation the authors observed, or expect in their own deployment over time. A conditional statement that performance may degrade if conditions, crops or practices differ from the training data is a limit of generalisability, not a barrier (D32).
   Rule: Not barriers: statements that something was not tested or not considered; limits of generalisability to other crops, sites or systems; constraints that were met (e.g. 'despite limited resources, it ran in real time').
   Rule: COMPUTE needs a reported problem: the model did not fit, ran too slowly, or features or variables had to be dropped. Choosing quantisation or a light model is optimisation, not a barrier.

