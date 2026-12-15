// Guest cookie jars. Each was minted from a clean browser visit (no login).
// UIFID_TEMP/ttwid are valid for roughly a year; refresh with scripts/mint-seeds.mjs.
// Keep this file private: these are anonymous session credentials, not accounts.
export const SEEDS = [
  {
    "id": "seed0",
    "ttwid": "1%7CqbJ4P9GlKif9prQe6q9WhapcO5AGNuc2WCvy7Zv7X_U%7C1797293156%7C4a734e502740df7f250b015cec3cda31d72dedf09941b66460ec8166902ea126",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd1132e4a76cf5df4bf8f3e46a5b35b82b8b621ada2443cd52f781057dca461b3696a63b982340885c19cc9edbc3a344783",
    "svwebid": "verify_mxnxxtah_6WzBb3x5_PY2V_4y9k_9Wi4_1RtjRgHhyYEB",
    "webid": "7719315273094514226",
    "created": 1797293157
  },
  {
    "id": "seed1",
    "ttwid": "1%7ChTwNrWv7faC-ZOGcU5dqYLm1D6Z5lb_7hvxKL1cttOw%7C1797293163%7Cadc0b18e0e8c6a5385beb5ca3d85ccd7372675b7450e7f867d514558a9d44cd2",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd1132e4a76cf5df4bf8f3e46a5b35b82b8b621ada2443cd52f781057dca461b369ffe40601c3508b3da206b55823d87d35",
    "svwebid": "verify_mxnxxyb7_d58WzpcM_3tRx_4m82_8jHD_eIZwrmacSNw3",
    "webid": "7719315264677021219",
    "created": 1797293163
  },
  {
    "id": "seed2",
    "ttwid": "1%7CZji16k4feqieVMgYutn3ShWJ6d9bjRGCgU5csPJEZAk%7C1797293169%7C03df73fa4cd665267fcd3558607ada670036798548790902a57d33fd4ab14848",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd1132e4a76cf5df4bf8f3e46a5b35b82b8b621ada2443cd52f781057dca461b369cfe567fa25c0bdba8313b16cd6060f06",
    "svwebid": "verify_mxnxy30j_seKnjQKi_NLjH_40OV_9diT_5mjfVNGZ0JAg",
    "webid": "7719315296729515560",
    "created": 1797293170
  }
];

export const DEVICE = {
  "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
  "screen": [
    1920,
    1080,
    1920,
    1040
  ],
  "window": [
    1920,
    1040,
    1920,
    953
  ],
  "hardware_concurrency": 16,
  "device_memory": 16,
  "platform": "Win32",
  "browser": "Chrome",
  "browser_version": "150.0.0.0"
};


// 热榜「话题 → 代表作品」要用的一对反爬凭证；只用来看公开热点页，不含账号。
// 过期后热点页会退回空壳，站点自动降级为跳原站；用 scripts/mint-seeds.mjs 重新铸。
export const HOT_AC = {
  "nonce": "06b207e9900715f80e61e",
  "signature": "_02B4Z6wo00f01f.q5hQAAIDCojauSmEIn.n.2sKAABTc47",
  "created": 1797291695
};
