/**
 * 存档的实际读写。只在这里接触 localStorage。
 */
import type { SaveData } from "../core/progress";
import { createEmptySave, parseSave } from "../core/progress";

const KEY = "shijianghu.save";

export interface SaveStore {
  load(): SaveData;
  save(data: SaveData): void;
  clear(): void;
}

function memoryStore(initial: SaveData): SaveStore {
  let current = initial;
  return {
    load: () => current,
    save: (data) => {
      current = data;
    },
    clear: () => {
      current = createEmptySave();
    },
  };
}

/** localStorage 不可用（隐私模式、存储配额）时退回到内存存档，游戏仍可玩。 */
export function createSaveStore(): SaveStore {
  try {
    const storage = window.localStorage;
    const load = (): SaveData => {
      const raw = storage.getItem(KEY);
      if (raw === null) return createEmptySave(Date.now());
      const parsed = parseSave(JSON.parse(raw));
      return parsed ?? createEmptySave(Date.now());
    };
    return {
      load,
      save: (data) => {
        try {
          storage.setItem(KEY, JSON.stringify(data));
        } catch {
          console.warn("存档写入失败（可能是存储空间不足）");
        }
      },
      clear: () => {
        storage.removeItem(KEY);
      },
    };
  } catch {
    console.warn("localStorage 不可用，本次进度不会被保存");
    return memoryStore(createEmptySave(Date.now()));
  }
}
