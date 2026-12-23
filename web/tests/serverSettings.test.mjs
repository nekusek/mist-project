import test from "node:test";
import assert from "node:assert/strict";
import { exportSettings, importSettings, serverValues } from "../src/utils/serverSettings.ts";

const values = serverValues({
  public_url: "http://192.0.2.10",
  settings: { dual_boot: "ubuntu", image_zstd: "1", pxe_deploy_pin: "hidden", host_prefix: "lab-" },
  multicast_defaults: { interface: "ens18", address: "239.1.1.1", min_receivers: 2, max_wait_sec: 60, ttl: 3, max_bitrate: "" },
});

test("transfer only portable settings and preserve the receiving server's network identity", () => {
  const file = exportSettings(values);
  assert.doesNotMatch(file, /ens18|192\.0\.2|hidden|pxe_deploy_pin/);
  const target = { public_url: "http://192.0.2.20", mcast_interface: "ens19" };
  assert.deepEqual({ ...target, ...importSettings(file) }, { ...values, ...target });
});

test("reject unexpected formats, fields and invalid choices before populating the form", () => {
  const backup = JSON.parse(exportSettings(values));
  for (const extra of [{ public_url: "x" }, { image_os: "invalid" }, { registration_mode: "invalid" }, { mcast_ttl: 1 }]) {
    assert.throws(() => importSettings(JSON.stringify({ ...backup, settings: { ...backup.settings, ...extra } })));
  }
  assert.throws(() => importSettings(JSON.stringify({ ...backup, format: "mist-settings-v2" })));
  delete backup.settings.image_zstd;
  assert.throws(() => importSettings(JSON.stringify(backup)));
});
