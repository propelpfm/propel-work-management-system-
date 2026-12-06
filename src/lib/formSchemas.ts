/** Schema-driven digitised versions of the company paper forms in the Forms & templates library. */

export type Prefill = 'site' | 'address' | 'date' | 'time' | 'user' | 'role';
export interface FormField {
  key: string; label: string; type: 'text' | 'textarea' | 'date' | 'time' | 'number' | 'checkbox' | 'select';
  options?: string[]; prefill?: Prefill; required?: boolean; placeholder?: string;
}
export interface FormColumn { key: string; label: string; type?: 'text' | 'number' | 'date' | 'checkbox'; }
export type FormSection =
  | { kind: 'fields'; title: string; fields: FormField[] }
  | { kind: 'checklist'; title: string; items: string[]; style: 'yesno' | 'initials' | 'reading' }
  | { kind: 'rows'; title: string; columns: FormColumn[]; minRows?: number }
  | { kind: 'note'; title: string; text: string };

export interface FormSchema {
  key: string;
  title: string;
  ref?: string;
  note?: string;
  meta: FormField[];
  sections: FormSection[];
  signatures: { label: string; prefill?: Prefill }[];
}

export const FORM_SCHEMAS: FormSchema[] = [
  {
    key: 'permit-to-work', title: 'Permit to Work', ref: 'PTW',
    meta: [
      { key: 'location', label: 'Location of work', type: 'text', prefill: 'site', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'fields', title: 'PART A: WORK REQUEST', fields: [
        { key: 'originatingUnit', label: 'Originating unit', type: 'text' },
        { key: 'supervisingOfficer', label: 'Supervising / relationship officer', type: 'text', prefill: 'user' },
        { key: 'summary', label: 'Summary of work to be done', type: 'textarea', required: true },
      ]},
      { kind: 'fields', title: 'PART B: FACILITY APPROVAL', fields: [
        { key: 'drawingsApproved', label: 'All civil, structural, electrical and mechanical drawings presented and approved (if applicable)', type: 'checkbox' },
        { key: 'toolsApproved', label: 'All work equipment and tools presented and approved (if applicable)', type: 'checkbox' },
        { key: 'departmentsInformed', label: 'Relevant departments informed (Electrical, Mechanical, Civil, I.T etc.)', type: 'checkbox' },
        { key: 'facilityApprover', label: 'Name (facility approver)', type: 'text' },
        { key: 'validFrom', label: 'Permit valid from (date)', type: 'date' },
        { key: 'validFromTime', label: 'From time', type: 'time' },
        { key: 'validTo', label: 'Permit valid to (date)', type: 'date' },
        { key: 'validToTime', label: 'To time', type: 'time' },
      ]},
      { kind: 'note', title: 'PART C: SAFETY', text: 'I confirm that I have inspected the work area detailed above and have briefed the contractor on PROPELPFM’s work safety rules and regulations, and that the work complies with PROPELPFM Work Safety Rules and Standards.' },
      { kind: 'fields', title: 'PART C: SAFETY — confirmation', fields: [
        { key: 'safetyConfirmed', label: 'Work area inspected and contractor briefed on PropelPFM safety rules', type: 'checkbox', required: true },
        { key: 'safetyOfficer', label: 'Safety approval — name', type: 'text' },
      ]},
      { kind: 'fields', title: 'PART D: DECLARATION BY CONTRACTOR', fields: [
        { key: 'contractorName', label: 'Contractor name', type: 'text' },
        { key: 'contractorCompany', label: 'Company / department', type: 'text' },
      ]},
    ],
    signatures: [
      { label: 'Safety approval' }, { label: 'Contractor declaration' },
      { label: 'Security approval' }, { label: 'Facilities Manager approval', prefill: 'user' },
    ],
  },
  {
    key: 'safe-work-permit', title: 'Safe Work Permit — Hot Works', ref: 'SWP',
    meta: [
      { key: 'serial', label: 'Serial no', type: 'text' },
      { key: 'startDate', label: 'SWP start date', type: 'date', prefill: 'date' },
      { key: 'facility', label: 'Facility', type: 'text', prefill: 'site', required: true },
      { key: 'workLocation', label: 'Work location', type: 'text', required: true },
    ],
    sections: [
      { kind: 'fields', title: 'General', fields: [
        { key: 'description', label: 'Description of work', type: 'textarea', required: true },
        { key: 'equipment', label: 'Permitted equipment or tools', type: 'text' },
        { key: 'permissionGivenTo', label: 'Permission given to', type: 'text' },
        { key: 'workers', label: 'Number of workers', type: 'number' },
        { key: 'scheduledFrom', label: 'Work scheduled from', type: 'date' },
        { key: 'scheduledFromTime', label: 'Time from', type: 'time' },
        { key: 'scheduledTo', label: 'Work scheduled to', type: 'date' },
        { key: 'scheduledToTime', label: 'Time to', type: 'time' },
      ]},
      { kind: 'fields', title: 'Activity includes (tick all that apply)', fields: [
        { key: 'actLoto', label: 'Lock-out tag-out', type: 'checkbox' },
        { key: 'actConfined', label: 'Confined spaces', type: 'checkbox' },
        { key: 'actHotWork', label: 'Hot work', type: 'checkbox' },
        { key: 'actExcavation', label: 'Excavation', type: 'checkbox' },
        { key: 'actOther', label: 'Other (describe)', type: 'text' },
      ]},
      { kind: 'fields', title: 'Non-routine / hazardous activity (tick all that apply)', fields: [
        { key: 'hzTower', label: 'Tower/mast repair', type: 'checkbox' },
        { key: 'hzRoofing', label: 'Roofing or electrical works', type: 'checkbox' },
        { key: 'hzHighVoltage', label: 'Working on electrical equipment > 600V', type: 'checkbox' },
        { key: 'hzOverhead', label: 'Overhead activities', type: 'checkbox' },
        { key: 'hzConstruction', label: 'Construction work / form work', type: 'checkbox' },
        { key: 'hzOverhaul', label: 'Overhauling of equipment', type: 'checkbox' },
        { key: 'hzDecommission', label: 'Unbolting, disconnecting, removal or decommissioning of devices/equipment', type: 'checkbox' },
        { key: 'hzTowerMember', label: 'Tower member replacement', type: 'checkbox' },
        { key: 'hzRemediation', label: 'Site remediation project', type: 'checkbox' },
        { key: 'hzContractorMaint', label: 'Any maintenance done by contractors', type: 'checkbox' },
        { key: 'hzHeight', label: 'Work at height above 1.8 metres', type: 'checkbox' },
        { key: 'hzOther', label: 'Other (describe)', type: 'text' },
      ]},
      { kind: 'checklist', title: 'Hazard analysis / work evaluation', style: 'yesno', items: [
        'Hazardous substance present', 'MSDS available', 'Atmospheric monitoring required',
        'Skin contact hazard', 'Inhalation hazard', 'Material tested for lead and/or asbestos',
        'Heat stress', 'Cold stress', 'Noise', 'Equipment-specific procedure sheet required',
        'Hazards to eyes', 'Cuts or abrasions', 'Barricades / warning signs or devices',
        'Ignition sources eliminated', 'Intrinsically safe equipment required', 'Lighting required',
        'Vehicular / pedestrian traffic', 'Overhead power lines', 'Affected employees notified',
        'Equipment isolated and secured', 'Equipment purged and/or drained', 'LOTO devices in place',
        'Fire extinguisher and first-aid kit available', 'Pre-job / pre-start-up safety briefing',
        'Fall protection required', 'Customer service centre notified',
        'Appropriate measures against snakes, wasps, other insects',
      ]},
      { kind: 'fields', title: 'PPE required (tick all that apply)', fields: [
        { key: 'ppeGlasses', label: 'Safety glasses with side shields', type: 'checkbox' },
        { key: 'ppeHardHat', label: 'Hard hat', type: 'checkbox' },
        { key: 'ppeBodySuit', label: 'Body suit', type: 'checkbox' },
        { key: 'ppeRespiratory', label: 'Respiratory protection', type: 'checkbox' },
        { key: 'ppeGoggles', label: 'Goggles', type: 'checkbox' },
        { key: 'ppeOther', label: 'Other PPE', type: 'text' },
      ]},
      { kind: 'fields', title: 'Emergency', fields: [
        { key: 'emergencyContact', label: 'Emergency contact number', type: 'text' },
      ]},
    ],
    signatures: [
      { label: 'Issuer (name & signature)', prefill: 'user' },
      { label: 'Receiver / contractor (name & signature)' },
      { label: 'Facilities Manager (name & signature)' },
    ],
  },
  {
    key: 'permission-items', title: 'Permission to Take Out Items', ref: 'PTI',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'rows', title: 'Items to be taken out', minRows: 1, columns: [
        { key: 'item', label: 'Item / description' }, { key: 'quantity', label: 'Quantity' }, { key: 'date', label: 'Date', type: 'date' },
      ]},
      { kind: 'fields', title: 'Taken by', fields: [
        { key: 'takenByName', label: 'Name', type: 'text', required: true },
        { key: 'takenByCompany', label: 'Company', type: 'text' },
        { key: 'takenByPhone', label: 'Phone no', type: 'text' },
        { key: 'furtherInfo', label: 'Further information', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: "Company's representative" }, { label: 'Chief Security Officer' },
      { label: 'Facilities Manager', prefill: 'user' },
    ],
  },
  {
    key: 'delivery-form', title: 'General Delivery Form', ref: 'GDF',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'rows', title: 'Items', minRows: 1, columns: [
        { key: 'description', label: 'Description' },
        { key: 'requested', label: 'Quantity requested', type: 'number' },
        { key: 'supplied', label: 'Quantity supplied', type: 'number' },
      ]},
      { kind: 'fields', title: 'Observations', fields: [
        { key: 'observations', label: "Facility team's observations / comments", type: 'textarea' },
      ]},
      { kind: 'fields', title: 'Parties', fields: [
        { key: 'receivedBy', label: 'Received by — name', type: 'text', prefill: 'user' },
        { key: 'clientName', label: "Client's name", type: 'text' },
        { key: 'clientPhone', label: "Client's phone no", type: 'text' },
      ]},
    ],
    signatures: [
      { label: 'Received by', prefill: 'user' }, { label: 'Client' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'diesel-delivery', title: 'Diesel Delivery Safety Checklist', ref: 'DDC',
    meta: [
      { key: 'supervisor', label: 'Supervisor', type: 'text', prefill: 'user' },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
      { key: 'time', label: 'Time', type: 'time', prefill: 'time' },
      { key: 'site', label: 'Delivery site', type: 'text', prefill: 'site', required: true },
      { key: 'location', label: 'Delivery location', type: 'text' },
    ],
    sections: [
      { kind: 'note', title: 'Before starting', text: 'Receive a separate ticket for each tank filled. For tank volumes, verify panel readings with dipstick measurements prior to filling. Ensure emergency contact information is readily available in case of a spill.' },
      { kind: 'checklist', title: 'Pre-delivery checklist', style: 'initials', items: [
        'Advise delivery personnel of the maximum delivery quantity for each diesel tank',
        'Confirm spill kits and fire extinguisher at fill location; confirm proper PPE is donned',
        'Place cones or barriers around truck and filling operation area; confirm truck wheels are chocked',
        'Confirm storm drain cover(s) in place; confirm rubber boom placed around fill location',
        'Check and confirm that delivery hose is in satisfactory condition',
        'Confirm the emergency shutdown method to stop truck pump (describe in notes)',
        'Containment pans in place under hose connections, pumps and other potential leaking devices',
        'Confirm connections secure at truck and delivery location',
        'Confirm communication with engineer monitoring system',
        'During delivery, maintain communication between engineer at tank monitoring system and truck',
      ]},
      { kind: 'fields', title: 'Tank limit', fields: [
        { key: 'maxFill', label: 'Do not fill tank above (%)', type: 'number' },
      ]},
      { kind: 'checklist', title: 'Post-delivery checklist', style: 'initials', items: [
        'Walk and lift delivery hose from truck to fill connection in order to empty hose',
        'Check sight glass at truck to confirm hose is empty prior to disconnection',
        'Confirm all connections removed and fill points secured',
        'Confirm delivery ticket quantities against dipstick / panel readings',
        'Remove cones, barriers and containment equipment; clear the area',
      ]},
    ],
    signatures: [
      { label: 'Supervisor', prefill: 'user' }, { label: 'Delivery personnel' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'generator-checklist', title: 'Generator Plant Inspection Sheet', ref: 'GEN',
    meta: [
      { key: 'plant', label: 'Plant', type: 'text', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
      { key: 'week', label: 'Week', type: 'text' },
      { key: 'time', label: 'Time', type: 'time', prefill: 'time' },
    ],
    sections: [
      { kind: 'checklist', title: 'Mechanical', style: 'reading', items: [
        'Generator room and plant clean', 'Loose bolts and nuts visible on engine',
        'Fan belt guard inspection', 'Obstruction in front of radiator grill',
      ]},
      { kind: 'checklist', title: 'Coolant', style: 'reading', items: [
        'Check / inspect and clean filter cap gasket on radiator', 'Engine radiator coolant level',
        'Engine coolant system leakages (visual)', 'Engine coolant static heaters (visual)',
      ]},
      { kind: 'checklist', title: 'Oil & fuel', style: 'reading', items: [
        'Engine crankcase oil level', 'Oil leaks visible on engine', 'Oil heaters',
        'Fuel (before run test)', 'Fuel supply lines (visual leakage)', 'Fuel supply level in tank (must be above 50%)',
      ]},
      { kind: 'checklist', title: 'Electrical', style: 'reading', items: [
        'Battery voltage / terminals', 'Control panel indicators and alarms',
        'Output voltage and frequency on run test', 'Automatic change-over operation',
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Comments / observations', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'Technician', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'ups-checklist', title: 'UPS Checklist', ref: 'UPS',
    meta: [
      { key: 'plant', label: 'Plant', type: 'text', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
      { key: 'time', label: 'Time', type: 'time', prefill: 'time' },
    ],
    sections: [
      { kind: 'checklist', title: 'Mechanical', style: 'reading', items: [
        'Loose bolts and nuts visible on panel', 'Obstruction in front of UPS panel',
      ]},
      { kind: 'checklist', title: 'Electrical', style: 'reading', items: [
        'Alarm', 'Output voltage / phase', 'Output load %', 'Output active power (kW)',
        'Output current', 'Output frequency (Hz)', 'Aux voltage', 'Aux frequency',
        'Input voltage', 'Input frequency', 'Battery voltage', 'Backup info capacity %', 'Internal temperature',
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Comments / observations', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'Technician', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'hvac-checklist', title: 'HVAC / Chiller Daily Checklist', ref: 'HVAC',
    meta: [
      { key: 'plant', label: 'Plant / unit', type: 'text', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
      { key: 'time', label: 'Time', type: 'time', prefill: 'time' },
    ],
    sections: [
      { kind: 'checklist', title: 'Daily routine check — chiller panel', style: 'reading', items: [
        'Check for abnormal noise / vibration in the panel', 'Check room temperature at 18°C',
        'Check any dust on the panel', 'Is MDB door and lock okay?',
        'Check if MDB room lighting is okay', 'Check for loose bolt and nut',
        'Any physical cable damage?', 'Any burnt cable noticed?',
        'Alarm indicators on the controller', 'Any tripped breaker present on the panel?',
        'Any burnt contactors?', 'Check chiller for excessive noise and vibration',
        'Check for oil leakages', 'Alarm', 'Check if motorized valve is in good condition',
      ]},
      { kind: 'rows', title: 'Readings', minRows: 1, columns: [
        { key: 'item', label: 'Reading (e.g. Load kVA, Current L1, Voltage L1-L2, Frequency, Ambient temp, CWH set point, Entering water temp, Leaving water temp, Refrigerant suction pressure)' },
        { key: 'value', label: 'Value' }, { key: 'notes', label: 'Notes' },
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Observations', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'Technician', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'split-unit-maintenance', title: 'Split Unit Maintenance Checklist', ref: 'AC',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'month', label: 'Month', type: 'text', placeholder: 'e.g. November 2026' },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'checklist', title: 'Outdoor unit', style: 'yesno', items: [
        'Inspect the unit for proper refrigerant level and adjust if necessary',
        'Measure high and low side system pressures',
        'Clean dirt, dust and debris from inside the cabinet',
        'Inspect the base pan to ensure drains do not have blockage; remove obstructions as necessary',
        'Inspect fan motor and fan blades for wear and damage',
        'Inspect the control panel; all wirings and connections (contactors, relays, circuit boards, capacitors, PCB etc.)',
        'Inspect compressor and associated tubing for damage; correct amperage and volt draw; functioning wire connections',
        'Make sure the unit is level',
      ]},
      { kind: 'checklist', title: 'Indoor unit', style: 'yesno', items: [
        'Inspect and clean blower assembly (housing, wheel and motor)',
        'Inspect the evaporator coil, drain pan and condensate drain lines; clean as needed',
        'Inspect for gas leaks',
        'Inspect the control box, associated controls, wiring and connections',
        'Clean or replace air filters',
        'Make sure unit is level',
      ]},
      { kind: 'checklist', title: 'While the system is working', style: 'yesno', items: [
        'Monitor system starting characteristics and capabilities',
        'Listen for abnormal noise',
        'Check for unusual odours or drains',
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Operation report — recommend repairs or replacement as necessary', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: "AC technician's sign", prefill: 'user' }, { label: "Facility Manager's sign" },
    ],
  },
  {
    key: 'sump-pump', title: 'Sump Pump Cleaning & Inspection Checklist', ref: 'SUMP',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'checklist', title: 'Inspection steps', style: 'initials', items: [
        'Check the sump pit for debris, sludge and obstructions',
        'Inspect the pump for visible signs of damage, corrosion or wear',
        'Ensure the pump is upright and stable',
        'Carefully remove the sump pump from the pit',
        'Avoid damaging the float switch or discharge pipe',
        'Rinse the pump exterior to remove dirt and grime',
        'Clean the intake screen and impeller to remove buildup',
        'Inspect the float switch for movement and cleanliness',
        'Remove debris, mud and sediment from the sump pit',
        'Use a wet/dry vacuum or scoop for thorough cleaning',
        'Inspect pit walls and floor for cracks or leaks',
        'Ensure the discharge pipe is securely attached',
        'Inspect the check valve for debris or backflow issues',
        'Clear any blockages in the discharge line',
        'Reinstall the sump pump securely in the pit',
        'Reconnect the power or plug the unit back in',
        'Pour water into the pit to test pump operation',
        'Verify float switch activates and pump discharges water properly',
        'Listen for unusual noises or vibrations',
        'Ensure water is being discharged away from the foundation',
        'Check for any leaks in pipes or fittings',
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'observations', label: 'Observations / issues', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'Technician', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'light-inspection', title: 'Monthly Building Light Inspection', ref: 'LIGHT',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'month', label: 'Month', type: 'text', placeholder: 'e.g. November 2026' },
    ],
    sections: [
      { kind: 'rows', title: 'Inspection grid — tick the weeks each light was confirmed working', minRows: 1, columns: [
        { key: 'area', label: 'Area / floor' }, { key: 'fitting', label: 'Light / fitting' },
        { key: 'w1', label: 'Week 1', type: 'checkbox' }, { key: 'w2', label: 'Week 2', type: 'checkbox' },
        { key: 'w3', label: 'Week 3', type: 'checkbox' }, { key: 'w4', label: 'Week 4', type: 'checkbox' },
        { key: 'w5', label: 'Week 5', type: 'checkbox' }, { key: 'notes', label: 'Notes' },
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Comments / replacements needed', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'FM / Tech / Reception', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'toilet-cleaning', title: 'Toilet Cleaning Checklist', ref: 'WC',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'rows', title: 'Checklist items — rate 1 (min) to 5 (max) per round', minRows: 1, columns: [
        { key: 'area', label: 'Area' }, { key: 'item', label: 'Checklist item' },
        { key: 'r1', label: '8AM', type: 'number' }, { key: 'r2', label: '11AM', type: 'number' },
        { key: 'r3', label: '2PM', type: 'number' }, { key: 'r4', label: '4PM', type: 'number' },
        { key: 'r5', label: '6PM', type: 'number' },
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Comments', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: "Cleaner's supervisor signature & date" }, { label: 'Facility Manager signature & date', prefill: 'user' },
    ],
  },
  {
    key: 'cleaning-stock', title: 'Cleaning Consumables Monthly Checklist', ref: 'CSTOCK',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'month', label: 'Month', type: 'text', placeholder: 'e.g. November 2026' },
    ],
    sections: [
      { kind: 'rows', title: 'Consumables', minRows: 1, columns: [
        { key: 'materialNo', label: 'Material number' }, { key: 'description', label: 'Description' },
        { key: 'qtySupplied', label: 'Qty supplied', type: 'number' }, { key: 'dateSupplied', label: 'Date supplied', type: 'date' },
        { key: 'qtyPrev', label: 'Qty in prev. month', type: 'number' }, { key: 'qtyCurr', label: 'Qty in curr. month', type: 'number' },
        { key: 'qtyStock', label: 'Qty in stock', type: 'number' },
      ]},
    ],
    signatures: [
      { label: 'Store keeper / supervisor', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'horticultural', title: 'Horticultural Monthly Assessment', ref: 'HORT',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
      { key: 'address', label: 'Address', type: 'text', prefill: 'address' },
      { key: 'month', label: 'Month', type: 'text', placeholder: 'e.g. October 2026' },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'checklist', title: 'Grass', style: 'yesno', items: [
        'The grass is cut at the appropriate height',
        'The sidewalks & borders are properly edged',
        'The grass exemplifies good colour',
        'Are there any insects or diseases present? (No = healthy)',
      ]},
      { kind: 'checklist', title: 'Flower beds', style: 'yesno', items: [
        'Beds are weed-free', 'Bed edges are even & crisp', 'Dead plants are removed from the bed',
        'The shrubs are correctly trimmed', 'Groundcover is correctly trimmed & not overbearing',
      ]},
      { kind: 'checklist', title: 'Trees & hedges', style: 'yesno', items: [
        'Trees and hedges are trimmed and shaped', 'No dead branches or hazards present',
        'Irrigation / watering is adequate',
      ]},
      { kind: 'fields', title: 'Report', fields: [
        { key: 'comments', label: 'Comments / recommendations', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'Assessor', prefill: 'user' }, { label: 'Facility Manager' },
    ],
  },
  {
    key: 'stock-bin-card', title: 'Stock Bin Card for Consumables', ref: 'BIN',
    meta: [
      { key: 'location', label: 'Location', type: 'text', prefill: 'site', required: true },
    ],
    sections: [
      { kind: 'rows', title: 'Stock movements', minRows: 1, columns: [
        { key: 'date', label: 'Date', type: 'date' }, { key: 'description', label: 'Description' },
        { key: 'supplied', label: 'Qty supplied', type: 'number' }, { key: 'used', label: 'Qty used', type: 'number' },
        { key: 'stockLevel', label: 'Stock level', type: 'number' }, { key: 'placeOfUsage', label: 'Place of usage' },
        { key: 'logNo', label: 'Log number' }, { key: 'requester', label: "Requester's name" },
        { key: 'technician', label: "Technician's name" },
      ]},
    ],
    signatures: [
      { label: "Requester's signature" }, { label: "Technician's signature", prefill: 'user' },
    ],
  },
  {
    key: 'contract-requisition', title: 'Contract Requisition Form', ref: 'CRF',
    meta: [
      { key: 'unit', label: 'Unit', type: 'text' },
      { key: 'contractOwner', label: 'Contract owner (unit member monitoring performance)', type: 'text', prefill: 'user' },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'note', title: 'Guidance', text: 'This form is to be filled to draft, review or amend any contract. It is the responsibility of the requesting entity / requesting staff to provide sufficient and robust information to enable Legal to draft, review or amend any contract.' },
      { kind: 'fields', title: 'PART B: COUNTER-PARTY INFORMATION', fields: [
        { key: 'partyName', label: 'Full registered name (as on certificate of registration)', type: 'text', required: true },
        { key: 'registeredAddress', label: 'Registered address (as filed with the CAC)', type: 'text' },
        { key: 'operatingAddress', label: 'Operating address (if different)', type: 'text' },
        { key: 'contactPerson', label: 'Contact person', type: 'text' },
        { key: 'contactEmail', label: 'Email address of contact', type: 'text' },
        { key: 'contactPhone', label: 'Phone no of contact', type: 'text' },
      ]},
      { kind: 'fields', title: 'PART C: RENEWALS / AMENDMENTS (if applicable)', fields: [
        { key: 'expiringContract', label: 'Contract that is expiring (name, parties and date)', type: 'textarea' },
        { key: 'expiryDate', label: 'Contract expiration date', type: 'date' },
        { key: 'renewalDate', label: 'Intended contract renewal date', type: 'date' },
        { key: 'expiringDuration', label: 'Duration of expiring contract', type: 'text' },
        { key: 'renewalDuration', label: 'Duration of renewal', type: 'text' },
        { key: 'durationChangeReason', label: 'If duration changed, reason for change', type: 'textarea' },
        { key: 'amendmentReason', label: 'Reasons for amendment', type: 'textarea' },
        { key: 'amendedClauses', label: 'Specific clauses to be amended and proposed amendments', type: 'textarea' },
      ]},
      { kind: 'fields', title: 'PART D: NEW CONTRACTS — KEY CONTRACT TERMS', fields: [
        { key: 'reason', label: 'Reason for entering the contract', type: 'textarea', required: true },
        { key: 'priorContract', label: 'Has the counterparty been engaged before? If yes, brief details', type: 'textarea' },
        { key: 'scope', label: 'Scope of work (goods or services agreed)', type: 'textarea', required: true },
        { key: 'deliverables', label: 'Key deliverables expected', type: 'textarea' },
        { key: 'milestones', label: 'Key milestones / timelines', type: 'textarea' },
        { key: 'amount', label: 'Total contract amount (same as approved amount)', type: 'text' },
        { key: 'installments', label: 'Payment installments (total and how payment is made)', type: 'textarea' },
        { key: 'vat', label: 'Inclusive or exclusive of VAT?', type: 'select', options: ['VAT inclusive', 'VAT exclusive'] },
      ]},
    ],
    signatures: [
      { label: 'Requesting staff', prefill: 'user' }, { label: 'Head of unit' }, { label: 'Legal' },
    ],
  },
  {
    key: 'expense-approval', title: 'Expense Approval Request', ref: 'EXP',
    meta: [
      { key: 'building', label: 'Building', type: 'text', prefill: 'site', required: true },
      { key: 'period', label: 'Financial period', type: 'text' },
      { key: 'requestedBy', label: 'Requested by', type: 'text', prefill: 'user' },
      { key: 'date', label: 'Date', type: 'date', prefill: 'date' },
    ],
    sections: [
      { kind: 'fields', title: 'Request', fields: [
        { key: 'background', label: 'Background / motivation', type: 'textarea', required: true },
        { key: 'itemType', label: 'Item type', type: 'select', options: ['Budgeted item', 'Unbudgeted item', 'Capex item'] },
      ]},
      { kind: 'rows', title: 'Items', minRows: 1, columns: [
        { key: 'item', label: 'Item / description and budget line item' },
        { key: 'cost', label: 'Cost (excl. VAT)', type: 'number' },
        { key: 'annualBudget', label: 'Annual budget amount', type: 'number' },
        { key: 'ytdExpense', label: 'YTD budget expense', type: 'number' },
        { key: 'variance', label: 'Variance over / (under)', type: 'number' },
        { key: 'altLine', label: 'Budget line item with budget available' },
      ]},
      { kind: 'fields', title: 'Totals', fields: [
        { key: 'totalBudget', label: 'Total R&M budget detail (NGN)', type: 'number' },
        { key: 'justification', label: 'Justification if over budget', type: 'textarea' },
      ]},
    ],
    signatures: [
      { label: 'Requested by', prefill: 'user' }, { label: 'Facility Manager' }, { label: 'Approver' },
    ],
  },
];

export const FORM_SCHEMA_MAP = new Map(FORM_SCHEMAS.map(schema => [schema.key, schema]));
export const templateKeyForFile = (file: string) => file.replace(/\.(docx?|xlsx|pdf)$/i, '');
