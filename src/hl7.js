'use strict';
// Zero-dependency HL7 v2.x parser, HIPAA Safe Harbor PHI tagger & de-identifier,
// batch validator, structured JSON exporter and R4 FHIR Bundle summary generator.

const SEGMENT_NAMES = {
  FHS: 'File Header', BHS: 'Batch Header', BTS: 'Batch Trailer', FTS: 'File Trailer',
  MSH: 'Message Header', EVN: 'Event Type', PID: 'Patient Identification', PD1: 'Patient Additional Demographic',
  NK1: 'Next of Kin / Associated Parties', PV1: 'Patient Visit', PV2: 'Patient Visit Additional Info',
  ORC: 'Common Order', OBR: 'Observation Request', OBX: 'Observation / Result', NTE: 'Notes and Comments',
  AL1: 'Patient Allergy Information', DG1: 'Diagnosis', PR1: 'Procedures', IN1: 'Insurance',
  GT1: 'Guarantor', RXA: 'Pharmacy/Treatment Administration', RXE: 'Pharmacy/Treatment Encoded Order',
  RXO: 'Pharmacy/Treatment Order', RXR: 'Pharmacy/Treatment Route', SCH: 'Scheduling Activity Information',
  MSA: 'Message Acknowledgment', ERR: 'Error', FT1: 'Financial Transaction',
};

const FIELD_NAMES = {
  MSH: {
    1: 'Field Separator', 2: 'Encoding Characters', 3: 'Sending Application', 4: 'Sending Facility',
    5: 'Receiving Application', 6: 'Receiving Facility', 7: 'Date/Time of Message', 8: 'Security',
    9: 'Message Type', 10: 'Message Control ID', 11: 'Processing ID', 12: 'Version ID',
    15: 'Accept Acknowledgment Type', 16: 'Application Acknowledgment Type', 18: 'Character Set',
  },
  EVN: { 1: 'Event Type Code', 2: 'Recorded Date/Time', 3: 'Date/Time Planned Event', 4: 'Event Reason Code', 6: 'Event Occurred' },
  PID: {
    1: 'Set ID', 2: 'Patient ID (External)', 3: 'Patient Identifier List (MRN)', 4: 'Alternate Patient ID',
    5: 'Patient Name', 6: 'Mother Maiden Name', 7: 'Date/Time of Birth', 8: 'Administrative Sex',
    9: 'Patient Alias', 10: 'Race', 11: 'Patient Address', 12: 'County Code',
    13: 'Phone Number - Home', 14: 'Phone Number - Business', 15: 'Primary Language', 16: 'Marital Status',
    18: 'Patient Account Number', 19: 'SSN Number - Patient', 22: 'Ethnic Group',
  },
  NK1: { 1: 'Set ID', 2: 'Name', 3: 'Relationship', 4: 'Address', 5: 'Phone Number', 6: 'Business Phone' },
  PV1: {
    1: 'Set ID', 2: 'Patient Class', 3: 'Assigned Patient Location', 4: 'Admission Type',
    7: 'Attending Doctor', 8: 'Referring Doctor', 10: 'Hospital Service', 18: 'Patient Type',
    19: 'Visit Number', 44: 'Admit Date/Time', 45: 'Discharge Date/Time',
  },
  ORC: { 1: 'Order Control', 2: 'Placer Order Number', 3: 'Filler Order Number', 5: 'Order Status', 9: 'Date/Time of Transaction', 12: 'Ordering Provider' },
  OBR: {
    1: 'Set ID', 2: 'Placer Order Number', 3: 'Filler Order Number', 4: 'Universal Service Identifier',
    7: 'Observation Date/Time', 14: 'Specimen Received Date/Time', 16: 'Ordering Provider',
    22: 'Results Rpt/Status Chng Date/Time', 24: 'Diagnostic Serv Sect ID', 25: 'Result Status',
  },
  OBX: {
    1: 'Set ID', 2: 'Value Type', 3: 'Observation Identifier', 4: 'Observation Sub-ID',
    5: 'Observation Value', 6: 'Units', 7: 'References Range', 8: 'Abnormal Flags',
    11: 'Observation Result Status', 14: 'Date/Time of the Observation', 15: 'Producer ID',
  },
  NTE: { 1: 'Set ID', 2: 'Source of Comment', 3: 'Comment' },
  AL1: { 1: 'Set ID', 2: 'Allergen Type Code', 3: 'Allergen Code/Mnemonic/Description', 4: 'Allergy Severity Code', 5: 'Allergy Reaction Code' },
  DG1: { 1: 'Set ID', 2: 'Diagnosis Coding Method', 3: 'Diagnosis Code', 4: 'Diagnosis Description', 5: 'Diagnosis Date/Time', 6: 'Diagnosis Type' },
  IN1: { 1: 'Set ID', 2: 'Insurance Plan ID', 3: 'Insurance Company ID', 4: 'Insurance Company Name', 16: 'Name of Insured', 18: 'Insured Date of Birth', 19: 'Insured Address', 36: 'Policy Number' },
  GT1: { 1: 'Set ID', 2: 'Guarantor Number', 3: 'Guarantor Name', 5: 'Guarantor Address', 6: 'Guarantor Phone', 12: 'Guarantor SSN' },
  MSA: { 1: 'Acknowledgment Code', 2: 'Message Control ID', 3: 'Text Message' },
  ERR: { 1: 'Error Code and Location', 2: 'Error Location', 3: 'HL7 Error Code', 4: 'Severity', 7: 'Diagnostic Information', 8: 'User Message' },
};

// HIPAA Safe Harbor PHI field map: segment -> Set of 1-based field indices
const PHI_FIELDS = {
  PID: new Set([2, 3, 4, 5, 6, 7, 9, 11, 13, 14, 18, 19]),
  NK1: new Set([2, 4, 5, 6]),
  PV1: new Set([19]),
  IN1: new Set([16, 18, 19, 36]),
  GT1: new Set([2, 3, 5, 6, 12]),
};

function isPhiField(segType, fieldIndex) {
  const set = PHI_FIELDS[segType];
  return Boolean(set && set.has(fieldIndex));
}

function fieldName(segType, fieldIndex) {
  return (FIELD_NAMES[segType] && FIELD_NAMES[segType][fieldIndex]) || `${segType}-${fieldIndex}`;
}

function parseFieldValue(raw, sep) {
  if (!raw) return { raw: '', repetitions: [] };
  const reps = raw.split(sep.rep).map((r) => {
    const comps = r.split(sep.comp).map((c) => {
      const subs = c.split(sep.sub);
      return { value: c, subcomponents: subs.length > 1 ? subs : undefined };
    });
    return { value: r, components: comps };
  });
  return { raw, repetitions: reps };
}

function firstComponent(fields, idx) {
  const f = fields.find((x) => x.index === idx);
  if (!f || !f.value) return '';
  if (f.repetitions && f.repetitions[0] && f.repetitions[0].components && f.repetitions[0].components[0]) {
    return f.repetitions[0].components[0].value;
  }
  return f.value;
}

function segmentPreview(segType, fields) {
  const get = (idx) => {
    const f = fields.find((x) => x.index === idx);
    return f ? f.value : '';
  };
  switch (segType) {
    case 'MSH': return `${get(9) || '-'} | Ctrl ${get(10) || '-'} | v${get(12) || '-'} | ${get(3) || '-'} -> ${get(5) || '-'}`;
    case 'PID': return `MRN ${get(3) || '-'} | ${get(5) || '-'} | DOB ${get(7) || '-'} | Sex ${get(8) || '-'}`;
    case 'PV1': return `Class ${get(2) || '-'} | Loc ${get(3) || '-'} | Visit ${get(19) || '-'}`;
    case 'OBR': return `${get(4) || '-'} | Order ${get(2) || get(3) || '-'} | Status ${get(25) || '-'}`;
    case 'OBX': return `${get(3) || '-'} = ${get(5) || '-'} ${get(6) || ''} [${get(8) || 'N'}] (${get(2) || '-'})`.trim();
    case 'DG1': return `${get(3) || '-'} ${get(4) || ''}`.trim();
    case 'AL1': return `${get(3) || '-'} (${get(4) || '-'})`;
    case 'NK1': return `${get(2) || '-'} (${get(3) || '-'})`;
    case 'NTE': return get(3) || '-';
    case 'MSA': return `${get(1) || '-'} | Ctrl ${get(2) || '-'} ${get(3) || ''}`.trim();
    default: return fields.slice(0, 4).map((f) => `${f.index}:${f.value}`).filter((x) => !x.endsWith(':')).join(' | ');
  }
}

function parseHl7(input) {
  const text = Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '');
  const cleanText = text.replace(/^\uFEFF/, '');
  const rawLines = cleanText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  const messages = [];
  const allSegments = [];
  const findings = [];
  const segmentCounts = {};
  const controlIds = new Map();

  let currentMsg = null;
  let currentSep = { field: '|', comp: '^', rep: '~', esc: '\\', sub: '&' };
  let totalPhiCount = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (!raw.trim()) continue;
    const lineNum = i + 1;
    const segType = raw.slice(0, 3);

    if (!/^[A-Z][A-Z0-9]{2}$/.test(segType)) {
      findings.push({ severity: 'error', line: lineNum, msgIndex: currentMsg ? currentMsg.index : 0, segment: segType, field: 'Segment ID', finding: `Invalid 3-character segment header "${raw.slice(0, 20)}"` });
      continue;
    }

    if (segType === 'MSH') {
      const fSep = raw.length > 3 ? raw[3] : '|';
      const encEnd = raw.indexOf(fSep, 4);
      const enc = encEnd === -1 ? raw.slice(4, 8) : raw.slice(4, encEnd);
      currentSep = {
        field: fSep,
        comp: enc[0] || '^',
        rep: enc[1] || '~',
        esc: enc[2] || '\\',
        sub: enc[3] || '&',
      };
      currentMsg = {
        index: messages.length + 1,
        startLine: lineNum,
        separators: { ...currentSep },
        messageType: '',
        controlId: '',
        version: '',
        sendingApp: '',
        receivingApp: '',
        timestamp: '',
        segments: [],
        phiCount: 0,
      };
      messages.push(currentMsg);
    } else if (!currentMsg && !['FHS', 'BHS', 'BTS', 'FTS'].includes(segType)) {
      findings.push({ severity: 'error', line: lineNum, msgIndex: 0, segment: segType, field: 'MSH', finding: `Segment ${segType} appeared before an MSH header` });
      currentMsg = {
        index: messages.length + 1,
        startLine: lineNum,
        separators: { ...currentSep },
        messageType: 'UNKNOWN',
        controlId: '',
        version: '',
        sendingApp: '',
        receivingApp: '',
        timestamp: '',
        segments: [],
        phiCount: 0,
      };
      messages.push(currentMsg);
    }

    const parts = raw.split(currentSep.field);
    const fields = [];
    let segPhiCount = 0;

    if (segType === 'MSH') {
      fields.push({ index: 1, name: fieldName('MSH', 1), value: currentSep.field, phi: false, repetitions: [] });
      for (let p = 1; p < parts.length; p++) {
        const fIdx = p + 1;
        const val = parts[p];
        const parsedVal = fIdx === 2 ? { raw: val, repetitions: [] } : parseFieldValue(val, currentSep);
        fields.push({ index: fIdx, name: fieldName('MSH', fIdx), value: val, phi: false, repetitions: parsedVal.repetitions });
      }
    } else {
      for (let p = 1; p < parts.length; p++) {
        const val = parts[p];
        const phi = Boolean(val) && isPhiField(segType, p);
        if (phi) { segPhiCount += 1; totalPhiCount += 1; }
        const parsedVal = parseFieldValue(val, currentSep);
        fields.push({ index: p, name: fieldName(segType, p), value: val, phi, repetitions: parsedVal.repetitions });
      }
    }

    const segObj = {
      index: allSegments.length + 1,
      msgIndex: currentMsg ? currentMsg.index : 0,
      line: lineNum,
      type: segType,
      name: SEGMENT_NAMES[segType] || (segType.startsWith('Z') ? 'Custom Z-Segment' : segType),
      preview: segmentPreview(segType, fields),
      phiCount: segPhiCount,
      fields,
      raw,
    };
    allSegments.push(segObj);
    segmentCounts[segType] = (segmentCounts[segType] || 0) + 1;

    if (currentMsg && !['FHS', 'BHS', 'BTS', 'FTS'].includes(segType)) {
      currentMsg.segments.push(segObj);
      currentMsg.phiCount += segPhiCount;
    }

    // Required-field validation per segment
    const valOf = (idx) => (fields.find((f) => f.index === idx) || { value: '' }).value;
    if (segType === 'MSH') {
      currentMsg.sendingApp = valOf(3);
      currentMsg.receivingApp = valOf(5);
      currentMsg.timestamp = valOf(7);
      currentMsg.messageType = valOf(9);
      currentMsg.controlId = valOf(10);
      currentMsg.version = valOf(12);
      if (!currentMsg.messageType) findings.push({ severity: 'error', line: lineNum, msgIndex: currentMsg.index, segment: 'MSH', field: 'MSH-9', finding: 'Missing Message Type (MSH-9)' });
      if (!currentMsg.controlId) findings.push({ severity: 'error', line: lineNum, msgIndex: currentMsg.index, segment: 'MSH', field: 'MSH-10', finding: 'Missing Message Control ID (MSH-10)' });
      else {
        if (controlIds.has(currentMsg.controlId)) {
          findings.push({ severity: 'warning', line: lineNum, msgIndex: currentMsg.index, segment: 'MSH', field: 'MSH-10', finding: `Duplicate Message Control ID "${currentMsg.controlId}" (first seen in message #${controlIds.get(currentMsg.controlId)})` });
        } else {
          controlIds.set(currentMsg.controlId, currentMsg.index);
        }
      }
      if (!currentMsg.version) findings.push({ severity: 'warning', line: lineNum, msgIndex: currentMsg.index, segment: 'MSH', field: 'MSH-12', finding: 'Missing Version ID (MSH-12)' });
    } else if (segType === 'PID') {
      if (!valOf(3)) findings.push({ severity: 'error', line: lineNum, msgIndex: currentMsg.index, segment: 'PID', field: 'PID-3', finding: 'Missing Patient Identifier List / MRN (PID-3)' });
      if (!valOf(5)) findings.push({ severity: 'warning', line: lineNum, msgIndex: currentMsg.index, segment: 'PID', field: 'PID-5', finding: 'Missing Patient Name (PID-5)' });
    } else if (segType === 'OBR') {
      if (!valOf(4)) findings.push({ severity: 'error', line: lineNum, msgIndex: currentMsg.index, segment: 'OBR', field: 'OBR-4', finding: 'Missing Universal Service Identifier (OBR-4)' });
    } else if (segType === 'OBX') {
      const vt = valOf(2);
      const obsId = valOf(3);
      const obsVal = valOf(5);
      if (!vt) findings.push({ severity: 'warning', line: lineNum, msgIndex: currentMsg.index, segment: 'OBX', field: 'OBX-2', finding: 'Missing Value Type (OBX-2)' });
      if (!obsId) findings.push({ severity: 'error', line: lineNum, msgIndex: currentMsg.index, segment: 'OBX', field: 'OBX-3', finding: 'Missing Observation Identifier (OBX-3)' });
      if (vt === 'NM' && obsVal && Number.isNaN(Number(obsVal))) {
        findings.push({ severity: 'warning', line: lineNum, msgIndex: currentMsg.index, segment: 'OBX', field: 'OBX-5', finding: `OBX-2 is NM (numeric) but OBX-5 "${obsVal}" is not a plain number` });
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const versions = Array.from(new Set(messages.map((m) => m.version).filter(Boolean)));

  return {
    messages,
    segments: allSegments,
    findings,
    segmentCounts,
    versions,
    stats: {
      messageCount: messages.length,
      segmentCount: allSegments.length,
      phiFieldCount: totalPhiCount,
      errorCount,
      warningCount,
    },
  };
}

function maskPhiValue(segType, fieldIdx, raw, sep) {
  if (!raw) return raw;
  // Preserve birth year only (YYYY) under Safe Harbor when DOB is 8+ digits
  if ((segType === 'PID' && fieldIdx === 7) || (segType === 'IN1' && fieldIdx === 18)) {
    const m = raw.match(/^(\d{4})/);
    return m ? `${m[1]}0101` : 'REDACTED';
  }
  if (segType === 'PID' && fieldIdx === 5) return `REDACTED${sep.comp}PATIENT`;
  if (segType === 'PID' && fieldIdx === 19) return 'XXX-XX-XXXX';
  if (segType === 'PID' && fieldIdx === 3) return 'MRN-REDACTED';
  if (segType === 'PID' && fieldIdx === 11) return `REDACTED${sep.comp}${sep.comp}REDACTED${sep.comp}XX${sep.comp}00000`;
  if (segType === 'PID' && (fieldIdx === 13 || fieldIdx === 14)) return '000-000-0000';
  return 'REDACTED';
}

function deidentifyHl7(parsed) {
  const outLines = [];
  const redactions = [];
  for (const seg of parsed.segments) {
    const msg = parsed.messages.find((m) => m.index === seg.msgIndex);
    const sep = msg ? msg.separators : { field: '|', comp: '^', rep: '~', esc: '\\', sub: '&' };
    if (seg.type === 'MSH') {
      outLines.push(seg.raw);
      continue;
    }
    const parts = seg.raw.split(sep.field);
    for (let p = 1; p < parts.length; p++) {
      if (parts[p] && isPhiField(seg.type, p)) {
        const before = parts[p];
        const after = maskPhiValue(seg.type, p, before, sep);
        parts[p] = after;
        redactions.push({
          line: seg.line,
          msgIndex: seg.msgIndex,
          segment: seg.type,
          field: `${seg.type}-${p}`,
          name: fieldName(seg.type, p),
          beforePreview: before.length > 4 ? `${before.slice(0, 2)}...(${before.length} chars)` : '***',
          after,
        });
      }
    }
    outLines.push(parts.join(sep.field));
  }
  const hl7Text = outLines.join('\r\n') + '\r\n';
  const mdLines = [
    '# HL7 v2 PHI De-identification Preview Report',
    '',
    `- Messages processed: ${parsed.stats.messageCount}`,
    `- Segments processed: ${parsed.stats.segmentCount}`,
    `- PHI fields masked: ${redactions.length}`,
    '',
    '| Line | Msg # | Field | Name | Masked Value |',
    '| ---: | ---: | --- | --- | --- |',
  ];
  for (const r of redactions) {
    mdLines.push(`| ${r.line} | ${r.msgIndex} | ${r.field} | ${r.name} | \`${r.after}\` |`);
  }
  if (!redactions.length) mdLines.push('| - | - | - | No HIPAA Safe Harbor PHI fields populated | - |');
  mdLines.push('');
  return { hl7Text, redactions, markdown: mdLines.join('\n') };
}

function buildValidationMarkdown(entries) {
  const lines = ['# HL7 v2 Batch Validation Report', ''];
  lines.push(`Files checked: ${entries.length}`);
  lines.push(`Total messages: ${entries.reduce((s, e) => s + e.parsed.stats.messageCount, 0)}`);
  lines.push(`Total segments: ${entries.reduce((s, e) => s + e.parsed.stats.segmentCount, 0)}`);
  lines.push(`Total PHI fields detected: ${entries.reduce((s, e) => s + e.parsed.stats.phiFieldCount, 0)}`);
  lines.push(`Total errors: ${entries.reduce((s, e) => s + e.parsed.stats.errorCount, 0)}`);
  lines.push(`Total warnings: ${entries.reduce((s, e) => s + e.parsed.stats.warningCount, 0)}`);
  lines.push('');

  for (const { fileName, parsed } of entries) {
    lines.push(`## ${fileName}`);
    lines.push('');
    lines.push(`- Messages: ${parsed.stats.messageCount} | Segments: ${parsed.stats.segmentCount} | Versions: ${parsed.versions.join(', ') || 'none'}`);
    lines.push(`- PHI fields: ${parsed.stats.phiFieldCount} | Errors: ${parsed.stats.errorCount} | Warnings: ${parsed.stats.warningCount}`);
    lines.push('');
    if (parsed.findings.length) {
      lines.push('| Severity | Line | Msg # | Segment | Field | Finding |');
      lines.push('| --- | ---: | ---: | --- | --- | --- |');
      for (const f of parsed.findings.slice(0, 200)) {
        lines.push(`| ${f.severity.toUpperCase()} | ${f.line} | ${f.msgIndex} | ${f.segment} | ${f.field} | ${f.finding} |`);
      }
      lines.push('');
    } else {
      lines.push('All required segment and field checks passed.');
      lines.push('');
    }
  }
  return lines.join('\n');
}

function buildMessagesJson(parsed, fileName = '') {
  return JSON.stringify({
    file: fileName,
    stats: parsed.stats,
    versions: parsed.versions,
    messages: parsed.messages.map((m) => ({
      index: m.index,
      messageType: m.messageType,
      controlId: m.controlId,
      version: m.version,
      sendingApp: m.sendingApp,
      receivingApp: m.receivingApp,
      timestamp: m.timestamp,
      phiCount: m.phiCount,
      segments: m.segments.map((s) => ({
        type: s.type,
        line: s.line,
        fields: s.fields.map((f) => ({ index: f.index, name: f.name, value: f.value, phi: f.phi })),
      })),
    })),
  }, null, 2) + '\n';
}

function buildFhirBundleJson(parsed, fileName = '') {
  const entries = [];
  for (const m of parsed.messages) {
    const pid = m.segments.find((s) => s.type === 'PID');
    const pv1 = m.segments.find((s) => s.type === 'PV1');
    const obrs = m.segments.filter((s) => s.type === 'OBR');
    const obxs = m.segments.filter((s) => s.type === 'OBX');
    const dg1s = m.segments.filter((s) => s.type === 'DG1');
    const al1s = m.segments.filter((s) => s.type === 'AL1');

    const patientId = `patient-${m.index}`;
    if (pid) {
      const mrn = firstComponent(pid.fields, 3);
      const nameField = pid.fields.find((f) => f.index === 5);
      const nameComps = nameField && nameField.repetitions[0] ? nameField.repetitions[0].components.map((c) => c.value) : [];
      const dobRaw = firstComponent(pid.fields, 7);
      const birthDate = dobRaw.length >= 8 ? `${dobRaw.slice(0, 4)}-${dobRaw.slice(4, 6)}-${dobRaw.slice(6, 8)}` : undefined;
      const sex = firstComponent(pid.fields, 8);
      const genderMap = { M: 'male', F: 'female', O: 'other', U: 'unknown' };
      entries.push({
        resource: {
          resourceType: 'Patient',
          id: patientId,
          identifier: mrn ? [{ value: mrn }] : [],
          name: nameComps.length ? [{ family: nameComps[0] || '', given: nameComps.slice(1).filter(Boolean) }] : [],
          gender: genderMap[sex] || 'unknown',
          ...(birthDate ? { birthDate } : {}),
        },
      });
    }
    if (pv1) {
      entries.push({
        resource: {
          resourceType: 'Encounter',
          id: `encounter-${m.index}`,
          status: 'finished',
          class: { code: firstComponent(pv1.fields, 2) || 'UNK' },
          subject: { reference: `Patient/${patientId}` },
          identifier: firstComponent(pv1.fields, 19) ? [{ value: firstComponent(pv1.fields, 19) }] : [],
        },
      });
    }
    obrs.forEach((obr, idx) => {
      const codeField = obr.fields.find((f) => f.index === 4);
      const comps = codeField && codeField.repetitions[0] ? codeField.repetitions[0].components.map((c) => c.value) : [];
      entries.push({
        resource: {
          resourceType: 'DiagnosticReport',
          id: `report-${m.index}-${idx + 1}`,
          status: 'final',
          code: { coding: [{ code: comps[0] || '', display: comps[1] || comps[0] || '' }] },
          subject: { reference: `Patient/${patientId}` },
        },
      });
    });
    obxs.forEach((obx, idx) => {
      const codeField = obx.fields.find((f) => f.index === 3);
      const comps = codeField && codeField.repetitions[0] ? codeField.repetitions[0].components.map((c) => c.value) : [];
      const val = firstComponent(obx.fields, 5);
      const unit = firstComponent(obx.fields, 6);
      const vt = firstComponent(obx.fields, 2);
      const obs = {
        resourceType: 'Observation',
        id: `obs-${m.index}-${idx + 1}`,
        status: 'final',
        code: { coding: [{ code: comps[0] || '', display: comps[1] || comps[0] || '' }] },
        subject: { reference: `Patient/${patientId}` },
      };
      if (vt === 'NM' && val && !Number.isNaN(Number(val))) {
        obs.valueQuantity = { value: Number(val), ...(unit ? { unit } : {}) };
      } else if (val) {
        obs.valueString = val;
      }
      entries.push({ resource: obs });
    });
    dg1s.forEach((dg1, idx) => {
      const codeField = dg1.fields.find((f) => f.index === 3);
      const comps = codeField && codeField.repetitions[0] ? codeField.repetitions[0].components.map((c) => c.value) : [];
      entries.push({
        resource: {
          resourceType: 'Condition',
          id: `condition-${m.index}-${idx + 1}`,
          code: { coding: [{ code: comps[0] || '', display: comps[1] || firstComponent(dg1.fields, 4) || '' }] },
          subject: { reference: `Patient/${patientId}` },
        },
      });
    });
    al1s.forEach((al1, idx) => {
      const codeField = al1.fields.find((f) => f.index === 3);
      const comps = codeField && codeField.repetitions[0] ? codeField.repetitions[0].components.map((c) => c.value) : [];
      entries.push({
        resource: {
          resourceType: 'AllergyIntolerance',
          id: `allergy-${m.index}-${idx + 1}`,
          code: { coding: [{ code: comps[0] || '', display: comps[1] || comps[0] || '' }] },
          patient: { reference: `Patient/${patientId}` },
        },
      });
    });
  }
  return JSON.stringify({
    resourceType: 'Bundle',
    type: 'collection',
    meta: { source: fileName },
    total: entries.length,
    entry: entries,
  }, null, 2) + '\n';
}

module.exports = {
  SEGMENT_NAMES,
  FIELD_NAMES,
  PHI_FIELDS,
  isPhiField,
  fieldName,
  parseHl7,
  deidentifyHl7,
  buildValidationMarkdown,
  buildMessagesJson,
  buildFhirBundleJson,
};
