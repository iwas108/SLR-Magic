Unit of analysis: One study = one deployed system. If a paper reports several systems or configurations, code the one the authors present as their final deployed system; list alternatives only where a field allows items (measurements, models).

Global rules:
- Code only what was built and tested in this paper. Exclude related work, future work and planned extensions.
- NR = searched and not found. NA = the field does not apply (only where the codebook allows NA). Never leave a field empty.
- OTHER requires other_text (1-5 words). Prefer an existing code when its definition fits.
- Every code and every item must cite at least one evidence item (verbatim quote + location). NR and NA need no evidence.
- Do not compute, convert or infer values. Derived variables (R/M/N status, lowest tier, agricultural label) are computed by software from the coded items.
- Set needs_review=true and confidence=LOW when the text is ambiguous.

1. twin_label [A. Scope] - How do the authors frame the system? (choose exactly one code)
   - DT_SELF: Self-labelled digital twin. The authors call their system a digital twin (or digital replica / virtual twin).
   - DT_FUNCTIONAL: Functional twin, not labelled. Not called a digital twin, but a model of the physical asset is synchronised with live sensor data and used for prediction or control on the deployed system (Search 2 equivalence rule).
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

3. hardware_units [B. Hardware] - List every physical computing device used in the reported experiments. (list items (status CODED or NR))
   * model_verbatim (text): Device name exactly as written, e.g. 'Raspberry Pi 4 Model B (4 GB)'. 'NR' if only the class is given.
   * tier (single_choice)
      - MCU: Microcontroller. Bare-metal or RTOS, no full OS; e.g. STM32, ESP32, Arduino, nRF52, MSP430.
      - SBC: Single-board computer. Linux-capable board without a dedicated AI accelerator; e.g. Raspberry Pi, BeagleBone.
      - ACCEL: Embedded AI accelerator module. Board with GPU/NPU/TPU; e.g. Jetson, Coral, Hailo, Kendryte K210.
      - FPGA_SOC: FPGA / programmable SoC. FPGA or SoC with programmable logic; e.g. Zynq, Cyclone.
      - IPC_PLC: Industrial PC / PLC / industrial edge device. DIN-rail or cabinet controllers, PLCs, industrial PCs, Siemens Industrial Edge.
      - MOBILE: Smartphone / tablet. Consumer mobile SoC.
      - EDGE_SERVER: Edge server / workstation / laptop. x86 PC, workstation or server placed at the edge.
      - RT_SIM: Real-time simulator. OPAL-RT, dSPACE, Typhoon HIL, Speedgoat and similar.
      - CLOUD: Cloud / remote data centre. Remote server or cloud service.
      - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   * role (single_choice)
      - TWIN_HOST: Runs (part of) the twin. Executes the twin model, prediction, state estimation or control logic of the twin.
      - GATEWAY: Gateway / data relay only. Forwards or pre-processes data; does not run the twin model.
      - SENSING: Sensing / acquisition only. Reads sensors; no twin computation.
      - PLANT_EMULATOR: Emulates the physical plant. Simulates the asset (HIL). Typical for RT_SIM.
      - TRAINING_ONLY: Training / development only. Used only to train or compile models, not during operation.
      - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Ghost hardware ban: a device mentioned only in related work, future work, or as data source of a public dataset is not listed.
   Rule: List each device once; if a device has two roles, choose the more computational one (TWIN_HOST > GATEWAY > SENSING).

4. topology [B. Hardware] - Where does the twin's computation run across the edge-cloud continuum during operation? (choose exactly one code)
   - EDGE_ONLY: Edge only. All twin computation on devices at the asset; no fog or cloud in the operational loop.
   - EDGE_FOG: Edge + fog/gateway. Split between the edge node and a local gateway or fog server; no cloud.
   - EDGE_CLOUD: Edge + cloud. Split between the edge and a remote cloud (with or without fog).
   - FOG_CENTRED: Fog-centred. Twin runs on a local server/gateway; edge devices only sense or actuate.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: A cloud dashboard that only displays data does not make the topology EDGE_CLOUD; code by where the twin model runs.

5. runtime_measurements [C. Runtime evidence] - List every runtime resource measurement or metric mention for the deployed system. (list items (status CODED or NR))
   * dimension (single_choice)
      - LATENCY: Latency / cycle time. Inference latency, control-cycle time, end-to-end loop delay, synchronisation delay. Training time is never latency.
      - MEMORY: Memory / storage. RAM/SRAM, flash, model or binary size on target, VRAM.
      - ENERGY: Energy / power. Power draw, energy per inference or cycle, supply current, battery life.
      - THERMAL: Device thermal. Die, board or enclosure temperature under load. Ambient or plant temperature is NOT device thermal.
      - NETWORK: Network performance. Measured transmission latency, throughput, packet delivery ratio, jitter, bandwidth use. A protocol name alone is not a measurement.
      - COMPUTE_UTIL: Compute utilisation. CPU/GPU utilisation %, FLOPs or MACs executed.
      - SIZE_MASS: Size / mass of the edge node. Physical dimensions or weight of the computing unit or its enclosure.
   * metric_verbatim (text): Metric name as written, e.g. 'average inference time'.
   * value (text): Number or range exactly as reported (e.g. '125-177'); empty if no number.
   * unit (text): Unit as reported (e.g. 'µs', 'kB SRAM', 'mW'); empty if none.
   * measured_on (single_choice)
      - TARGET: Target edge hardware. Measured on a device that has role TWIN_HOST in hardware_units.
      - HOST: Host / desktop / server. Measured on a development PC, workstation or cloud.
      - SIMULATED: Simulated / estimated. Simulator output, analytical estimate, datasheet value, parameter count.
      - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   * phase (single_choice)
      - RUNTIME: During operation. While the twin runs (inference, control, synchronisation).
      - TRAINING: Training / offline. Training, compilation or offline benchmarking outside the operational loop.
      - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   * location (text): Section, table or figure, e.g. 'Table IV', 'Section 5.2', 'Fig. 7'; no page numbers. Required when value is filled.
   Rule: One item per dimension per reported configuration; if many configurations, record the deployed one and put the range in value.
   Rule: Do not convert units. Do not compute values.

6. resource_budget [C. Runtime evidence] - Are explicit hardware/network limits stated that the design had to fit (e.g. '256 kB SRAM', '8-byte CAN payload')? (list items (status CODED or NR))
   * resource (text): e.g. 'SRAM', 'CAN payload', 'battery capacity'
   * limit_value (text)
   * unit (text)
   Rule: Hard limits of the hardware or link only; design targets and achieved values go to runtime_measurements.

7. power_source [D. Deployment context] - What powered the edge node during the reported test? (choose exactly one code)
   - MAINS: Mains / grid / bench supply. Wall power or lab power supply.
   - VEHICLE: Vehicle bus. Power from the vehicle or machine electrical system.
   - BATTERY: Battery. Battery-only during the test.
   - HARVEST: Solar / energy harvesting. PV or other harvesting, with or without storage.
   - MIXED: Mixed. More than one of the above for different nodes.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Code the computing node, not the monitored plant.
   Rule: Do not infer MAINS from 'lab bench' unless a power supply or wall power is mentioned; otherwise NR.

8. test_setting [D. Deployment context] - Where was the system tested? (choose exactly one code)
   - LAB: Lab bench. Bench or lab rig with real hardware.
   - HIL: Real-time simulator (HIL). Twin hardware connected to an emulated plant.
   - SCALED: Scaled physical testbed. Physical scale model or pilot rig of the asset.
   - FIELD: Field / operational site. Deployed at the real site: factory line, greenhouse, vehicle on road.
   - MIXED: Mixed. Several of the above.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.

9. trial_duration [D. Deployment context] - Longest continuous operation of the deployed system reported. (value + unit)
   * value (text)
   * unit (text): s, min, h, days, months
   * single_run (boolean): true if only a short demonstration run is described
   Rule: If nothing is stated, value='', single_run=false and status NR.

10. physical_twin_type [D. Deployment context] - What is the physical counterpart of the twin in the experiment? (choose exactly one code)
   - REAL: Real asset. The actual machine, plant or crop.
   - EMULATED: Emulated plant (HIL). Plant simulated on a real-time simulator or second computer.
   - SCALED: Scaled / model asset. Laboratory scale model or prototype of the asset.
   - MIXED: Mixed. Several of the above.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: HIL rule: EMULATED studies stay in the cohort only if the twin runs on real embedded hardware; flag for sensitivity analysis.

11. enclosure [D. Deployment context] - Is the edge node's enclosure, size or mass reported? (choose exactly one code)
   - SIZE_MASS: Size and/or mass reported. Dimensions or weight of the node/enclosure given.
   - ENCLOSURE_ONLY: Enclosure mentioned, no size/mass. Housing or IP rating mentioned without dimensions.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.

12. models [E. Prediction and control] - List the model(s) that form the operational twin (prediction, estimation, simulation). (list items (status CODED or NR))
   * name_verbatim (text): As written, e.g. '2-layer LSTM', 'extended Kalman filter'.
   * family (single_choice)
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
   * role (single_choice)
      - DEPLOYED: Final deployed model. Runs in the reported system.
      - BASELINE: Baseline / comparison only. Only compared against; not deployed.
   * host (single_choice)
      - EDGE: Edge device. Runs on a TWIN_HOST device at the asset.
      - FOG: Gateway / fog. Runs on a local gateway or server.
      - CLOUD: Cloud. Runs remotely.
      - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   * asset_nature (single_choice)
      - PHYSICAL: Physical / technical asset. Machines, circuits, structures, climate of a building.
      - BIOLOGICAL: Biological asset. Crop, plant, animal, microbial process.
      - HYBRID: Both. Couples a biological and a technical system, e.g. crop + greenhouse climate.
   Rule: Software frameworks (TensorFlow Lite, ONNX Runtime) are not models; they go to optimisation.
   Rule: Baselines are listed with role=BASELINE so that analyses can exclude them.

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

14. actuation [E. Prediction and control] - Does the system act on the physical asset? (choose exactly one code)
   - AUTO: Yes - automatic. Twin output drives actuators without human approval.
   - HUMAN: Yes - human approves. Twin recommends; a human confirms each action.
   - ADVISORY: No - advisory / monitoring only. Prediction, monitoring or visualisation only.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.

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
   Must hold: actuation == 'ADVISORY' -> control_paradigm == 'NA'
   Must hold: control_paradigm == 'NA' -> actuation == 'ADVISORY'

16. protocols [F. Data exchange] - Which communication links and protocols are used in operation? (list items (status CODED or NR))
   * name_verbatim (text)
   * layer (single_choice)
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
   - MODEL_DRIFT: Model drift / generalisation. Model accuracy degrades over time or across conditions.
   - SECURITY: Security / privacy. Cybersecurity or data privacy concerns.
   - OTHER: Other (specify). None of the codes fits. Fill other_text with 1-5 words. Reviewed in the codebook-amendment step.
   - NR: Not reported. The full text does not report this. Use only after searching methods, results, tables and figures.
   Rule: Only barriers about the authors' own system, from results/discussion/limitations; generic background statements do not count.
