// Cloudflare validation branch only. Never fall back to production VPS/GitHub data.
window.KYOTEI_DATA_BASES = [new URL("./cloudflare-data/", location.href).href.replace(/\/$/, "")];
window.KYOTEI_LIVE_DATA_BASES = [window.KYOTEI_DATA_BASES[0] + "/live"];
window.KYOTEI_DATA_BASE = window.KYOTEI_DATA_BASES[0];
window.KYOTEI_VALIDATION_MODE = true;
