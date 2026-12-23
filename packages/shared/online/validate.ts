// Nodeの型ストリップ(サーバー)でも読み込まれるため、TypeScript 固有のランタイム構文(enum等)は使わない。

export const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
