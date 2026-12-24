/** Covers keys and passwords in a line that will be shared. */
export const hideSecrets = s =>
  s
    .replace(/\b((?:password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*)\S+/gi, '$1[hidden]')
    .replace(/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, '[key hidden]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[key hidden]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, '[token hidden]');
