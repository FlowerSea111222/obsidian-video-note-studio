// 仅用于 `npm run typecheck`（tsc --noEmit --checkJs）的最小全局声明。
// src/lib/*.js 同时跑在 Obsidian 渲染进程与 Node 离线单测里，用到的 Node 专有全局只有 Buffer，
// 不值得为此引入整套 @types/node；其余全局（crypto / TextEncoder / console 等）都由 DOM / ES 标准库提供。
// UMD 尾部的 `typeof module` 判断也会在 checkJs 下被检查，这里一并声明。
declare const Buffer: {
  from(data: ArrayBuffer | ArrayBufferView | string | ArrayLike<number>, encodingOrOffset?: string | number, length?: number): {
    length: number;
    toString(encoding?: string): string;
    buffer: ArrayBufferLike;
    byteOffset: number;
    byteLength: number;
  };
  concat(list: unknown[], totalLength?: number): {
    length: number;
    toString(encoding?: string): string;
    buffer: ArrayBufferLike;
    byteOffset: number;
    byteLength: number;
  };
};
declare const module: { exports: unknown } | undefined;
