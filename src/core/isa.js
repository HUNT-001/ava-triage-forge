// RV32IM mnemonic for a commit-log record or mismatch entry.
// Same rules as ava-relate-graph, so a bug has the same signature in the
// graph and in Jira: disasm's first token wins, the decoder is the fallback.

const ALIASES = {
  nop: 'addi', mv: 'addi', li: 'addi', not: 'xori', neg: 'sub', seqz: 'sltiu',
  snez: 'sltu', j: 'jal', jr: 'jalr', ret: 'jalr', beqz: 'beq', bnez: 'bne',
  blez: 'bge', bgez: 'bge', bltz: 'blt', bgtz: 'blt', csrr: 'csrrs',
  csrw: 'csrrw', csrs: 'csrrs', csrc: 'csrrc',
};
const BRANCH = { 0: 'beq', 1: 'bne', 4: 'blt', 5: 'bge', 6: 'bltu', 7: 'bgeu' };
const LOAD = { 0: 'lb', 1: 'lh', 2: 'lw', 4: 'lbu', 5: 'lhu' };
const STORE = { 0: 'sb', 1: 'sh', 2: 'sw' };
const OPIMM = { 0: 'addi', 2: 'slti', 3: 'sltiu', 4: 'xori', 6: 'ori', 7: 'andi' };
const OP = { '0,0': 'add', '0,32': 'sub', '1,0': 'sll', '2,0': 'slt', '3,0': 'sltu',
  '4,0': 'xor', '5,0': 'srl', '5,32': 'sra', '6,0': 'or', '7,0': 'and' };
const MULDIV = ['mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu'];
const CSR = { 1: 'csrrw', 2: 'csrrs', 3: 'csrrc', 5: 'csrrwi', 6: 'csrrsi', 7: 'csrrci' };
const SYS = { 0x00000073: 'ecall', 0x00100073: 'ebreak', 0x30200073: 'mret', 0x10500073: 'wfi' };

export function decode(word) {
  const op = word & 0x7f;
  const f3 = (word >>> 12) & 7;
  const f7 = word >>> 25;
  switch (op) {
    case 0x37: return 'lui';
    case 0x17: return 'auipc';
    case 0x6f: return 'jal';
    case 0x67: return f3 === 0 ? 'jalr' : null;
    case 0x63: return BRANCH[f3] ?? null;
    case 0x03: return LOAD[f3] ?? null;
    case 0x23: return STORE[f3] ?? null;
    case 0x13:
      if (f3 === 1 && f7 === 0) return 'slli';
      if (f3 === 5) return { 0: 'srli', 32: 'srai' }[f7] ?? null;
      return OPIMM[f3] ?? null;
    case 0x33: return f7 === 1 ? MULDIV[f3] : (OP[`${f3},${f7}`] ?? null);
    case 0x0f: return 'fence';
    case 0x73: return f3 === 0 ? (SYS[word >>> 0] ?? null) : (CSR[f3] ?? null);
    default: return null;
  }
}

export function mnemonic(rec) {
  const dis = rec?.disasm;
  if (dis) {
    const tok = String(dis).trim().split(/\s+/)[0].toLowerCase();
    return ALIASES[tok] ?? tok;
  }
  const raw = rec?.instr;
  if (raw === undefined || raw === null) return 'unknown';
  const word = typeof raw === 'string' ? Number.parseInt(raw, 16) : Number(raw);
  if (Number.isNaN(word)) return 'unknown';
  return decode(word >>> 0) ?? 'unknown';
}
