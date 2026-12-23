import test from "node:test";
import assert from "node:assert/strict";
import { Sound, BGM } from "../src/audio.js";

test("Sound works safely in Node without DOM/AudioContext", () => {
  const initial = Sound.isEnabled();
  assert.equal(typeof initial, "boolean");
  assert.equal(Sound.toggle(), !initial);
  assert.equal(Sound.toggle(), initial);

  // Calling SFX methods should not throw in Node
  Sound.select();
  Sound.draw();
  Sound.shield();
  Sound.hit();
  Sound.split();
  Sound.cancel();
  Sound.breakShield();
  Sound.backlash();
  Sound.victory();
});

test("BGM mode switching and toggle work safely in Node without DOM", () => {
  const initial = BGM.isEnabled();
  assert.equal(typeof initial, "boolean");
  assert.equal(BGM.getMode(), "battle");
  assert.equal(BGM.setMode("boss"), "boss");
  assert.equal(BGM.getMode(), "boss");
  assert.equal(BGM.setMode("calm"), "calm");
  assert.equal(BGM.getMode(), "calm");
  assert.equal(BGM.setMode("unknown"), "battle");
  assert.equal(BGM.getMode(), "battle");

  assert.equal(BGM.toggle(), !initial);
  assert.equal(BGM.toggle(), initial);
  BGM.unlock();
  BGM.stop();
});
