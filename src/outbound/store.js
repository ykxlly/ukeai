// 通話記録と拒否リストの保存。
// MVP では JSON ファイルへ原子的に書く。本番では Firestore へ差し替える前提で、
// インターフェースだけを固定する。
//
// 拒否の記録は他の処理より先に書き込む。書き込みに失敗したら例外を投げ、
// 呼び出し側はその相手への再架電を止める（設計書の記録の節）。

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { normalizePhone } from "./campaign.js";

const EMPTY = { campaigns: [], calls: [], doNotCall: [] };

export function createOutboundStore({ filePath = process.env.OUTBOUND_STORE_PATH ?? "data/outbound.json" } = {}) {
  let cache = null;
  let queue = Promise.resolve();

  async function load() {
    if (cache) return cache;
    try {
      cache = { ...EMPTY, ...JSON.parse(await readFile(filePath, "utf8")) };
    } catch {
      cache = structuredClone(EMPTY);
    }
    return cache;
  }

  async function persist() {
    await mkdir(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    await writeFile(tmp, JSON.stringify(cache, null, 2));
    await rename(tmp, filePath);
  }

  function mutate(fn) {
    const run = queue.then(async () => {
      await load();
      const result = fn(cache);
      await persist();
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    async createCampaign({ name, targets }) {
      return mutate((data) => {
        const campaign = {
          id: randomUUID(),
          name: name ?? "outbound",
          createdAt: new Date().toISOString(),
          targets
        };
        data.campaigns.push(campaign);
        return campaign;
      });
    },

    async listCampaigns() {
      return (await load()).campaigns;
    },

    async getCampaign(id) {
      return (await load()).campaigns.find((campaign) => campaign.id === id) ?? null;
    },

    async recordCall(call) {
      return mutate((data) => {
        if (call.addToDoNotCall || call.outcome === "do_not_call" || call.outcome === "wrong_number") {
          const phone = normalizePhone(call.phone);
          if (phone && !data.doNotCall.includes(phone)) data.doNotCall.push(phone);
        }
        const record = { id: randomUUID(), recordedAt: new Date().toISOString(), ...call };
        data.calls.push(record);
        return record;
      });
    },

    async listCalls(campaignId) {
      const calls = (await load()).calls;
      return campaignId ? calls.filter((call) => call.campaignId === campaignId) : calls;
    },

    async doNotCallSet() {
      return new Set((await load()).doNotCall);
    },

    async addDoNotCall(phone) {
      return mutate((data) => {
        const normalized = normalizePhone(phone);
        if (normalized && !data.doNotCall.includes(normalized)) data.doNotCall.push(normalized);
        return normalized;
      });
    }
  };
}
