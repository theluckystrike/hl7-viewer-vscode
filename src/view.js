'use strict';
// View model for HL7 v2 Message Viewer: segment tree/table pagination, search/filter and field detail.

class Hl7ViewModel {
  constructor(parsed, name, fileSize) {
    this.parsed = parsed;
    this.name = name;
    this.fileSize = fileSize;
    this.filter = { text: '', segment: '', message: '' };
    this.filtered = parsed.segments.slice();
  }

  summary() {
    const s = this.parsed.stats;
    return {
      name: this.name,
      fileSize: this.fileSize,
      versions: this.parsed.versions,
      messageCount: s.messageCount,
      segmentCount: s.segmentCount,
      phiFieldCount: s.phiFieldCount,
      errorCount: s.errorCount,
      warningCount: s.warningCount,
      segmentTypes: Object.entries(this.parsed.segmentCounts).sort((a, b) => b[1] - a[1]),
      messages: this.parsed.messages.map((m) => ({
        index: m.index,
        startLine: m.startLine,
        messageType: m.messageType,
        controlId: m.controlId,
        version: m.version,
        sendingApp: m.sendingApp,
        receivingApp: m.receivingApp,
        timestamp: m.timestamp,
        segmentCount: m.segments.length,
        phiCount: m.phiCount,
      })),
      findings: this.parsed.findings.slice(0, 150),
    };
  }

  totalCount() {
    return this.parsed.segments.length;
  }

  count() {
    return this.filtered.length;
  }

  setFilter(f) {
    const text = f && typeof f.text === 'string' ? f.text.trim().toLowerCase() : '';
    const segment = f && typeof f.segment === 'string' ? f.segment.trim().toUpperCase() : '';
    const message = f && typeof f.message === 'string' ? f.message.trim() : '';
    this.filter = { text, segment, message };
    this.filtered = this.parsed.segments.filter((s) => {
      if (segment && s.type !== segment) return false;
      if (message && String(s.msgIndex) !== message) return false;
      if (text) {
        const hay = `${s.type} ${s.name} ${s.preview} ${s.raw}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
    return this.filtered.length;
  }

  rows(from, limit) {
    const start = Math.max(0, Number(from) || 0);
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return this.filtered.slice(start, start + n).map((s) => ({
      index: s.index,
      msgIndex: s.msgIndex,
      line: s.line,
      type: s.type,
      name: s.name,
      fieldCount: s.fields.length,
      phiCount: s.phiCount,
      preview: s.preview,
    }));
  }

  detail(index) {
    return this.parsed.segments.find((x) => x.index === index) || this.parsed.segments[0] || null;
  }
}

module.exports = { Hl7ViewModel };
