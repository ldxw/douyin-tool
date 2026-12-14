// Guest cookie jars. Each was minted from a clean browser visit (no login).
// UIFID_TEMP/ttwid are valid for roughly a year; refresh with scripts/mint-seeds.mjs.
// Keep this file private: these are anonymous session credentials, not accounts.
export const SEEDS = [
  {
    "id": "seed0",
    "ttwid": "1%7C2OFaXZuX0-r0BNPaNAJkDv5rf7bMlUUNchncxwdIAW8%7C1797234625%7Cdbb6bcf15df8d58b2d6dac1f4a83af14de745190cdb29d078cc87020fd23020f",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd14f238b2ea8b190145a4afc8534241c1e927b3ac679bb892f1f851ead698be8c187f7798dd4b756b973e973feccc02a4d",
    "svwebid": "verify_mxmz3a13_KMk90ZUG_JvSV_4drw_9tj4_fEymz62yIJlx",
    "webid": "7719063868744926746",
    "created": 1797234627
  },
  {
    "id": "seed1",
    "ttwid": "1%7CBrRCIfrA_00-p2fggILt9Srfnuycn0dSXiqGWb3nA28%7C1797234631%7C507774757d85163a09632b9868235d9fa542fd333ade0f621f2007a49dba15a2",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd14f238b2ea8b190145a4afc8534241c1e5a0f19372804fdc2fcea3897dc8127054b8b627604948ac99c6a71a848f5d964",
    "svwebid": "verify_mxmz3fkh_GjeE7ZzQ_KAQO_4CFP_9GX8_1YxDPeoapANj",
    "webid": "7719063903364515378",
    "created": 1797234633
  },
  {
    "id": "seed2",
    "ttwid": "1%7CnnAgKeuolgo6IBzj3nehBD6R_FUxtfSk8cNFqe5AJ9s%7C1797234638%7C1ce9681b04ebb4f96eaebaf733a24eeaa720133b02f6e463d524b0709a7ed7ec",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd14f238b2ea8b190145a4afc8534241c1e5a0f19372804fdc2fcea3897dc812705e33df3e84ada0e463df21494651627ac",
    "svwebid": "verify_mxmz3kcg_yP4GAZ4F_WDBU_4koz_ABeq_pR3d9faIgo7E",
    "webid": "7719063903758730767",
    "created": 1797234639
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
