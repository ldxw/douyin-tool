// Guest cookie jars. Each was minted from a clean browser visit (no login).
// UIFID_TEMP/ttwid are valid for roughly a year; refresh with scripts/mint-seeds.mjs.
// Keep this file private: these are anonymous session credentials, not accounts.
export const SEEDS = [
  {
    "id": "seed0",
    "ttwid": "1%7C5QTGc2oGutct--VM7bf0I8hgSXEs3-YXPnZAPLOJ81o%7C1798339288%7C5c7332bf749735b48e65c2832a199081a2de323470372dd571c42a7e4cae1e0a",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd12db45e198956b100e9ed189be084a5e9685d563774827405c44c4416901c5c305b0b1bbd96fd302efe1a148a76304df6",
    "svwebid": "verify_my58s6dp_9IQnTokk_yS63_4n2N_BTHj_dgbRwIYaKoX9",
    "webid": "7723808381543007763",
    "created": 1798339292
  },
  {
    "id": "seed1",
    "ttwid": "1%7CMoJ5Y7DDX3bNpC1H00IzBxsBcqBW7P4U8lHU1nGz5JM%7C1798339293%7C4d749fee51b474011fcf94d3c40bfcc82d5b03ad2ded49fba20d75a0bb19fa3b",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd12db45e198956b100e9ed189be084a5e9fe328eec1cbcd7e9afcde74ec82949aedb6303136a7d0b9ab673ad95b5bb049f",
    "svwebid": "verify_my58s9ik_GeNgsuKv_bmZz_4CKJ_9Qiv_Qzzdch84JAeC",
    "webid": "7723808414115677705",
    "created": 1798339296
  },
  {
    "id": "seed2",
    "ttwid": "1%7CK245uF7l5F8R_98tnvK-5OnL-13zzcjfSxX4xShA7QI%7C1798339297%7C1587818dffd0e622f4f55cfb6dfa017ba56a7de6ce42d07a0044705f2570440a",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd12db45e198956b100e9ed189be084a5e95c2ddaacda7d20c0371251aa0d1ba751d25d729ecc686a3ccd49d48d5597e93a",
    "svwebid": "verify_my58scmg_XwPJCuNv_ifQt_4RJJ_9kw0_Nu6OIHLCHidi",
    "webid": "7723808421463688730",
    "created": 1798339300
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
  "nonce": "06b307ae100ddfa3bbafc",
  "signature": "_02B4Z6wo00f01sUhI1wAAIDBmP1rAeFieWrFEQfAANqF38",
  "created": 1798339300
};
