/**
 * Showdown! Duel & Standoff System — Single-file build v5
 * Player rolls own draw + shot, first-blood looping, nerve bonus display
 */

const MODULE_ID = "showdown-duel-system";

/* ============================================================ */
/*  ShowdownSocket                                               */
/* ============================================================ */

class ShowdownSocket {
  static SOCKET_ID = `module.${MODULE_ID}`;
  static _handlers = {};

  static initialize() {
    game.socket.on(this.SOCKET_ID, (data) => {
      const { type, payload } = data;
      console.log(`Showdown! | Socket received: ${type}`, payload);
      this._route(type, payload);
    });
    console.log("Showdown! | Socket initialized");
  }

  static emit(type, payload) {
    game.socket.emit(this.SOCKET_ID, { type, payload });
    this._route(type, payload);
  }

  static _route(type, payload) {
    switch (type) {
      case "PC_DECISION": this._onPCDecision(payload); break;
      case "PC_DRAW_RESULT": this._onPCDrawResult(payload); break;
      case "PC_SHOT_RESULT": this._onPCShotResult(payload); break;
      case "ROUND_RESULT": Hooks.callAll("showdownRoundResult", payload); break;
      case "DRAW_RESULTS": Hooks.callAll("showdownDrawResults", payload); break;
      case "PHASE_CHANGE": _onPhaseChange(payload); break;
      case "PLAY_SOUND": ShowdownAudio.playLocal(payload.soundKey); break;
      case "NPC_TELL": Hooks.callAll("showdownNPCTell", payload); break;
      case "PROMPT_PLAYER": this._onPromptPlayer(payload); break;
      case "PROMPT_PLAYER_DRAW": this._onPromptPlayerDraw(payload); break;
      case "PROMPT_PLAYER_SHOT": this._onPromptPlayerShot(payload); break;
      case "SHOWDOWN_START": _onShowdownStart(payload); break;
      case "SET_WEAPON": this._onSetWeapon(payload); break;
      case "SHOWDOWN_END": _cleanupShowdown(); break;
      case "SHOW_LETTERBOX": _showLetterboxLocal(); break;
      case "REMOVE_LETTERBOX": _removeLetterboxLocal(); break;
      case "ZOOM_TO": _zoomToLocal(payload); break;
      case "ZOOM_RESET": _zoomResetLocal(); break;
      case "WINNER_SCREEN": _showWinnerScreen(payload); break;
      case "REFRESH_UI": _refreshUI(); break;
    }
  }

  static _onPCDecision(payload) {
    if (!game.user.isGM) return;
    const { combatId, decision } = payload;
    const combat = game.combats.get(combatId);
    if (!combat) return;
    combat.setFlag(MODULE_ID, "pcDecision", decision);
    const npcDecision = combat.getFlag(MODULE_ID, "npcDecision");
    if (npcDecision != null && this._handlers.onBothDecisions) {
      this._handlers.onBothDecisions(combat, decision, npcDecision);
    }
  }

  static _onPCDrawResult(payload) {
    if (!game.user.isGM) return;
    const { combatId, total, nat20 } = payload;
    console.log(`Showdown! | GM received PC draw result: ${total} (nat20: ${nat20})`);
    if (this._handlers.onPCDrawResult) this._handlers.onPCDrawResult(combatId, total, nat20);
  }

  static _onPCShotResult(payload) {
    if (!game.user.isGM) return;
    const { combatId, atkTotal, dmgTotal, atkNat20 } = payload;
    console.log(`Showdown! | GM received PC shot result: atk ${atkTotal}, dmg ${dmgTotal}`);
    if (this._handlers.onPCShotResult) this._handlers.onPCShotResult(combatId, atkTotal, dmgTotal, atkNat20);
  }

  static _onPromptPlayer(payload) {
    if (game.user.isGM) return;
    const { pcActorId, combatId, round } = payload;
    const actor = game.actors.get(pcActorId);
    if (!actor?.isOwner) return;
    console.log("Showdown! | Player prompted for decision, round", round);
    _showPlayerDecisionDialog(combatId, round);
  }

  static _onPromptPlayerDraw(payload) {
    if (game.user.isGM) return;
    const { pcActorId, combatId, nerveBonus } = payload;
    const actor = game.actors.get(pcActorId);
    if (!actor?.isOwner) return;
    console.log("Showdown! | Player prompted to DRAW, nerve bonus:", nerveBonus);
    _showPlayerDrawDialog(combatId, nerveBonus);
  }

  static _onPromptPlayerShot(payload) {
    if (game.user.isGM) return;
    const { pcActorId, combatId, drawAdvantage, drawTotal, drawNat20 } = payload;
    const actor = game.actors.get(pcActorId);
    if (!actor?.isOwner) return;
    console.log("Showdown! | Player prompted to SHOOT, advantage:", drawAdvantage);
    _showPlayerShotDialog(combatId, drawAdvantage, drawTotal, drawNat20);
  }

  static async _onSetWeapon(payload) {
    if (!game.user.isGM) return;
    const { combatId, combatantId, weaponId } = payload;
    const combat = game.combats.get(combatId);
    if (combat) {
      await combat.setFlag(MODULE_ID, `weapon_${combatantId}`, weaponId);
      console.log(`Showdown! | Weapon set for combatant ${combatantId}: ${weaponId}`);
    }
  }

  static onBothDecisions(callback) { this._handlers.onBothDecisions = callback; }
  static onPCDrawResult(callback) { this._handlers.onPCDrawResult = callback; }
  static onPCShotResult(callback) { this._handlers.onPCShotResult = callback; }
}

/* ============================================================ */
/*  ShowdownAudio                                                */
/* ============================================================ */

class ShowdownAudio {
  static BASE_PATH = `modules/${MODULE_ID}/sounds/`;
  static SOUNDS = { tick: "clock-tick.ogg", tension: "tension-loop.ogg", draw: "sting-draw.ogg", gunshot: "gunshot.ogg", ricochet: "ricochet.ogg", whistle: "whistle.ogg", flinch: "flinch.ogg", winner: "winner-sting.ogg", loser: "loser-sting.ogg" };
  static _tensionSound = null;

  static async playForAll(soundKey) {
    if (!this.SOUNDS[soundKey]) return;
    this.playLocal(soundKey);
    ShowdownSocket.emit("PLAY_SOUND", { soundKey });
  }

  static async playLocal(soundKey) {
    if (!game.settings.get(MODULE_ID, "enableAudio")) return;
    const filename = this.SOUNDS[soundKey];
    if (!filename) return;
    try { await foundry.audio.AudioHelper.play({ src: this.BASE_PATH + filename, volume: 0.8, loop: false }); }
    catch (err) { /* Sound files may not exist yet — non-fatal */ }
  }

  static async startTensionLoop(round = 1) {
    if (!game.settings.get(MODULE_ID, "enableAudio")) return;
    this.stopTensionLoop();
    try { this._tensionSound = await foundry.audio.AudioHelper.play({ src: this.BASE_PATH + this.SOUNDS.tension, volume: Math.min(0.2 + (round * 0.08), 0.9), loop: true }); }
    catch (err) { /* non-fatal */ }
  }

  static stopTensionLoop() { if (this._tensionSound) { try { this._tensionSound.stop(); } catch(e) {} this._tensionSound = null; } }
  static async playDrawSequence() { this.stopTensionLoop(); await this.playForAll("draw"); }
  static async playGunshot(hit = true) { await this.playForAll("gunshot"); if (!hit) setTimeout(() => this.playForAll("ricochet"), 400); }

  /* ---- Playlist Music ---- */
  static _activePlaylist = null;
  static _activeSound = null;

  /** Start playing the configured showdown playlist song */
  static async startPlaylistMusic() {
    if (!game.user.isGM) return;
    const playlistName = game.settings.get(MODULE_ID, "showdownPlaylist");
    if (!playlistName) return;
    const playlist = game.playlists.find(p => p.name === playlistName);
    if (!playlist) {
      console.warn(`Showdown! | Playlist "${playlistName}" not found.`);
      ui.notifications.warn(`Showdown! Playlist "${playlistName}" not found.`);
      return;
    }
    // Find the specific song, or use the first one
    const songName = game.settings.get(MODULE_ID, "showdownSong");
    let sound;
    if (songName) {
      sound = playlist.sounds.find(s => s.name === songName);
      if (!sound) {
        console.warn(`Showdown! | Song "${songName}" not found in playlist "${playlistName}". Using first track.`);
        sound = playlist.sounds.contents[0];
      }
    } else {
      sound = playlist.sounds.contents[0];
    }
    if (!sound) {
      console.warn(`Showdown! | Playlist "${playlistName}" has no sounds.`);
      return;
    }
    this._activePlaylist = playlist;
    this._activeSound = sound;
    try {
      await playlist.playSound(sound);
      console.log(`Showdown! | Playing "${sound.name}" from playlist "${playlist.name}"`);
    } catch (err) {
      console.error("Showdown! | Error starting playlist music:", err);
    }
  }

  /** Stop the showdown playlist music */
  static async stopPlaylistMusic() {
    if (!game.user.isGM) return;
    if (this._activePlaylist && this._activeSound) {
      try {
        await this._activePlaylist.stopSound(this._activeSound);
        console.log("Showdown! | Stopped playlist music.");
      } catch (err) {
        console.error("Showdown! | Error stopping playlist music:", err);
      }
    }
    this._activePlaylist = null;
    this._activeSound = null;
  }

  /** Play the winner sting sound */
  static async playWinnerSting() {
    await this.playForAll("winner");
  }
}

/* ============================================================ */
/*  ShowdownRolls                                                */
/* ============================================================ */

class ShowdownRolls {
  /** Rotating save sequence for staredown rounds */
  static SAVE_SEQUENCE = [
    { ability: "wis", label: "Wisdom", flavor: "Read your opponent..." },
    { ability: "con", label: "Constitution", flavor: "Steady your hands..." },
    { ability: "cha", label: "Charisma", flavor: "Stare them down..." },
    { ability: "wis", label: "Wisdom", flavor: "Stay composed..." },
    { ability: "dex", label: "Dexterity", flavor: "Grip your weapon..." },
  ];

  /** Get the save info for a given round (1-indexed, wraps around) */
  static getSaveForRound(round) {
    const idx = ((round - 1) % this.SAVE_SEQUENCE.length);
    return this.SAVE_SEQUENCE[idx];
  }

  /**
   * Nerve Check — rotating saves with dynamic DC.
   * DC starts at base, then:
   *   - +2 per previous PASS
   *   - +4 per previous FAIL
   * Recovery: passing while shaken gives +3 nerve and "steeled" status
   */
  static async nerveCheck(combatant, round) {
    const nerve = combatant.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null };
    const baseDC = game.settings.get(MODULE_ID, "nerveDCBase");

    // Dynamic DC: stored on the combatant's nerve state, starts at base
    const dc = nerve.dc ?? baseDC;

    // Get rotating save for this round
    const save = this.getSaveForRound(round);
    const abilityMod = combatant.actor?.system?.abilities?.[save.ability]?.mod ?? 0;

    const roll = new Roll(`1d20 + ${abilityMod}`);
    await roll.evaluate();
    const success = roll.total >= dc;

    // Build rich chat flavor
    const saveLabel = `${save.label} Save`;
    const modStr = abilityMod >= 0 ? `+${abilityMod}` : `${abilityMod}`;

    let resultText = "";
    let resultClass = "";
    if (success && nerve.isShaken) {
      // EPIC COMEBACK
      resultText = `🔥 Steels their nerve! COMEBACK!`;
      resultClass = "showdown-nerve-comeback";
    } else if (success) {
      resultText = `✊ Holds steady...`;
      resultClass = "showdown-nerve-success";
    } else {
      resultText = `😰 Flinches!`;
      resultClass = "showdown-nerve-fail";
    }

    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: combatant.actor }),
      flavor: `<div class="showdown-chat showdown-chat-nerve">
        <strong>Nerve Check — ${saveLabel} (DC ${dc})</strong>
        <div class="showdown-nerve-flavor"><em>${save.flavor}</em></div>
        <div class="showdown-nerve-formula">1d20 ${modStr} (${save.label})</div>
        <div class="showdown-nerve-result ${resultClass}">${resultText}</div>
      </div>`
    });

    return { success, total: roll.total, dc, roll, save, wasShaken: nerve.isShaken };
  }

  /** Get NPC stat hint for GM — shows modifier and odds for next round's save */
  static getNPCHint(combatant, round, currentDC) {
    const save = this.getSaveForRound(round);
    const mod = combatant.actor?.system?.abilities?.[save.ability]?.mod ?? 0;
    const needed = currentDC - mod;
    const chance = Math.min(100, Math.max(5, Math.round((21 - Math.max(1, needed)) / 20 * 100)));
    const modStr = mod >= 0 ? `+${mod}` : `${mod}`;
    const risk = chance >= 75 ? "Safe" : chance >= 50 ? "Risky" : chance >= 25 ? "Dangerous" : "Suicidal";
    const riskColor = chance >= 75 ? "#4a8" : chance >= 50 ? "#ca4" : chance >= 25 ? "#c64" : "#c44";
    return { save, mod, modStr, needed, chance, risk, riskColor };
  }

  static async drawRoll(combatant) {
    const nerve = combatant.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false };
    const nerveBonus = nerve.bonus ?? 0;
    const roll = new Roll(`1d20 + @abilities.dex.mod + ${nerveBonus}`, combatant.actor.getRollData());
    await roll.evaluate();
    const nat20 = (roll.dice[0]?.total ?? 0) === 20;
    const shakenNote = nerve.isShaken ? `<div class="showdown-nerve-shaken">😰 Shaken — no further nerve gained</div>` : "";
    const steeledNote = nerve.steeled ? `<div class="showdown-nerve-steeled">🔥 Steeled — comeback nerve!</div>` : "";
    await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor: combatant.actor }), flavor: `<div class="showdown-chat showdown-chat-draw"><strong>⚡ DRAW!</strong>${nerveBonus > 0 ? `<div class="showdown-nerve-applied">Nerve Bonus: +${nerveBonus}</div>` : `<div class="showdown-nerve-applied">No nerve bonus</div>`}<div class="showdown-draw-formula">1d20 + DEX${nerveBonus > 0 ? ` + ${nerveBonus} (nerve)` : ""}</div>${shakenNote}${steeledNote}${nat20 ? `<div class="showdown-nat20">🎯 NATURAL 20!</div>` : ""}</div>` });
    return { total: roll.total, nat20, roll };
  }

  /**
   * Get all firearms from an actor's inventory.
   * Checks for the "Firearm" weapon property (system.properties has "fir")
   * Falls back to any ranged weapon if no firearms found.
   */
  static getFirearms(actor) {
    if (!actor?.items) return [];
    const items = actor.items.contents;
    // First try: weapons with the firearm property
    let firearms = items.filter(i => {
      if (i.type !== "weapon") return false;
      const props = i.system?.properties;
      if (!props) return false;
      // dnd5e stores properties as a Set or array of strings
      if (props instanceof Set) return props.has("fir");
      if (Array.isArray(props)) return props.includes("fir");
      // Could also be an object
      if (typeof props === "object") return props.fir === true;
      return false;
    });
    // Fallback: any ranged weapon
    if (firearms.length === 0) {
      firearms = items.filter(i => {
        if (i.type !== "weapon") return false;
        const range = i.system?.range;
        const actionType = i.system?.actionType;
        return (range?.value > 0 || actionType === "rwak");
      });
    }
    return firearms;
  }

  /**
   * Roll attack using an actual weapon item.
   * Uses the weapon's native attack formula + draw advantage modifier.
   */
  static async weaponAttackRoll(combatant, weapon, drawAdvantage) {
    const actor = combatant.actor;
    if (!actor || !weapon) return { total: 0, nat20: false };

    // Get the weapon's attack bonus (to-hit)
    const rollData = actor.getRollData();
    // dnd5e weapon attack: d20 + ability mod + proficiency (if proficient)
    const abilityMod = weapon.abilityMod ?? "dex";
    const mod = rollData.abilities?.[abilityMod]?.mod ?? rollData.abilities?.dex?.mod ?? 0;
    const prof = (weapon.system?.proficient !== false && weapon.system?.proficient !== 0)
      ? (rollData.attributes?.prof ?? 0) : 0;
    const weaponBonus = weapon.system?.attack?.bonus ?? 0;
    const magicBonus = weapon.system?.magicalBonus ?? 0;

    const dieFormula = drawAdvantage === "advantage" ? "2d20kh" : drawAdvantage === "disadvantage" ? "2d20kl" : "1d20";
    const bonusTotal = mod + prof + (parseInt(weaponBonus) || 0) + (parseInt(magicBonus) || 0);
    const formula = `${dieFormula} + ${bonusTotal}`;

    const roll = new Roll(formula);
    await roll.evaluate();
    const nat20 = roll.dice[0]?.results?.some(r => r.result === 20 && r.active) ?? false;

    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor }),
      flavor: `<div class="showdown-chat showdown-chat-shot">
        <strong>🔫 ${combatant.name} fires their ${weapon.name}!</strong>
        <div class="showdown-weapon-info">${weapon.name} (${dieFormula} + ${bonusTotal})</div>
        ${drawAdvantage === "advantage" ? `<div class="showdown-advantage">⚡ Faster draw — Advantage!</div>` : ""}
        ${drawAdvantage === "disadvantage" ? `<div class="showdown-disadvantage">🐌 Slow draw — Disadvantage</div>` : ""}
        ${nat20 ? `<div class="showdown-nat20">🎯 NATURAL 20!</div>` : ""}
      </div>`
    });

    return { total: roll.total, nat20, roll };
  }

  /**
   * Roll damage using an actual weapon item + draw tier bonuses.
   * Uses the weapon's base damage dice, doubles them for auto-crit.
   */
  static async weaponDamageRoll(combatant, weapon, drawTotal, drawNat20, atkNat20 = false) {
    const actor = combatant.actor;
    const rollData = actor.getRollData();

    // Get weapon's base damage
    const dmgParts = weapon.system?.damage?.parts ?? [];
    let baseDice = "1d10"; // fallback
    let baseMod = "";
    if (dmgParts.length > 0) {
      baseDice = dmgParts[0][0] ?? "1d10"; // e.g. "2d6 + @mod"
    }
    // For dnd5e 4.x+, damage might be in a different format
    if (weapon.system?.damage?.base) {
      const base = weapon.system.damage.base;
      const num = base.number ?? 1;
      const die = base.denomination ?? 6;
      const bonus = base.bonus ?? "";
      baseDice = `${num}d${die}${bonus ? " + " + bonus : ""}`;
    }

    // Auto-crit: double the dice
    const autoCrit = game.settings.get(MODULE_ID, "autoCrit");
    let critDice = baseDice;
    if (autoCrit || atkNat20) {
      critDice = baseDice.replace(/(\d+)d(\d+)/g, (m, count, sides) => `${parseInt(count) * 2}d${sides}`);
    }

    // Ability modifier for damage
    const abilityMod = weapon.abilityMod ?? "dex";
    const mod = rollData.abilities?.[abilityMod]?.mod ?? rollData.abilities?.dex?.mod ?? 0;

    // Magic bonus
    const magicBonus = parseInt(weapon.system?.magicalBonus) || 0;

    // Draw tier bonuses
    const t1 = game.settings.get(MODULE_ID, "drawBonusTier1");
    const t2 = game.settings.get(MODULE_ID, "drawBonusTier2");
    const t3 = game.settings.get(MODULE_ID, "drawBonusTier3");
    let drawBonus = "", tierLabel = "";
    if (drawTotal >= t3) { drawBonus = " + 1d8"; tierLabel = "🔥 Unholy Fast — +1d8"; }
    else if (drawTotal >= t2) { drawBonus = " + 1d6"; tierLabel = "⚡ Fastest Hand — +1d6"; }
    else if (drawTotal >= t1) { drawBonus = " + 1d4"; tierLabel = "💨 Lightning Quick — +1d4"; }
    let nat20Bonus = drawNat20 ? " + 1d10" : "";

    // Build final formula: weapon dice + mod + magic + draw bonus + nat20 bonus
    const formula = `${critDice} + ${mod}${magicBonus ? ` + ${magicBonus}` : ""}${drawBonus}${nat20Bonus}`;
    const dmgRoll = new Roll(formula, rollData);
    await dmgRoll.evaluate();

    await dmgRoll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor }),
      flavor: `<div class="showdown-chat showdown-chat-damage">
        <strong>💥 BANG! — ${weapon.name}</strong>
        <div class="showdown-weapon-formula">${critDice}${autoCrit ? " (auto-crit!)" : ""} + ${mod} (DEX)${magicBonus ? ` + ${magicBonus} (magic)` : ""}</div>
        ${tierLabel ? `<div class="showdown-draw-bonus">${tierLabel}</div>` : ""}
        ${drawNat20 ? `<div class="showdown-draw-bonus showdown-nat20">🎯 Legendary draw — +1d10</div>` : ""}
      </div>`
    });

    return { total: dmgRoll.total, roll: dmgRoll };
  }

  /** Full shot sequence using a weapon */
  static async shotWithWeapon(combatant, target, weapon, drawAdvantage, drawTotal, drawNat20) {
    const atk = await this.weaponAttackRoll(combatant, weapon, drawAdvantage);
    const dmg = await this.weaponDamageRoll(combatant, weapon, drawTotal, drawNat20, atk.nat20);
    return { atkTotal: atk.total, dmgTotal: dmg.total, atkNat20: atk.nat20, atkRoll: atk.roll, dmgRoll: dmg.roll };
  }

  static getDrawAdvantage(myDraw, theirDraw) {
    const t = game.settings.get(MODULE_ID, "drawAdvantageThreshold");
    const gap = myDraw - theirDraw;
    return gap >= t ? "advantage" : gap <= -t ? "disadvantage" : "normal";
  }
}

/* ============================================================ */
/*  Mixin base                                                   */
/* ============================================================ */

const { HandlebarsApplicationMixin } = foundry.applications.api;

/* ============================================================ */
/*  ShowdownHUD                                                  */
/* ============================================================ */

class ShowdownHUD extends HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  static instance = null;
  combat = null;

  static DEFAULT_OPTIONS = {
    id: "showdown-hud",
    classes: ["showdown-hud"],
    position: { width: 800, height: "auto" },
    window: { frame: false, title: "", minimizable: false, resizable: false }
  };

  static PARTS = {
    hud: { template: `modules/${MODULE_ID}/templates/showdown-hud.hbs` }
  };

  static launch(combat) {
    if (this.instance) { this.instance.combat = combat; this.instance.render(true); }
    else { this.instance = new this(); this.instance.combat = combat; this.instance.render(true); }
    Hooks.on("showdownPhaseChange", () => { if (this.instance) this.instance.render(); });
    Hooks.on("showdownDrawResults", () => { if (this.instance) this.instance.render(); });
    Hooks.on("showdownNPCTell", (p) => { if (this.instance) this.instance._onNPCTell(p); });
  }

  async close(options) { ShowdownHUD.instance = null; return super.close(options); }

  async _prepareContext() {
    const combat = this.combat ?? game.combat;
    if (!combat || !combat.getFlag(MODULE_ID, "isShowdown")) return { active: false };
    const phase = combat.getFlag(MODULE_ID, "phase") ?? "staredown";
    const tensionRound = combat.getFlag(MODULE_ID, "tensionRound") ?? 0;
    const pcId = combat.getFlag(MODULE_ID, "pcCombatantId");
    const npcId = combat.getFlag(MODULE_ID, "npcCombatantId");
    const pc = pcId ? combat.combatants.get(pcId) : null;
    const npc = npcId ? combat.combatants.get(npcId) : null;
    const pcNerve = pc?.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null, steeled: false };
    const npcNerve = npc?.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null, steeled: false };
    const bpr = game.settings.get(MODULE_ID, "nerveBonusPerRound");
    const drawWinner = combat.getFlag(MODULE_ID, "drawWinner");
    const maxChambers = 6;
    const pcFilled = Math.min(Math.floor(pcNerve.bonus / bpr), maxChambers);
    const npcFilled = Math.min(Math.floor(npcNerve.bonus / bpr), maxChambers);
    return {
      active: true, phase, tensionRound, isGM: game.user.isGM,
      isStaredown: phase === "staredown", isDraw: phase === "draw", isShot: phase === "shot",
      pc: pc ? { name: pc.name, img: pc.actor?.img ?? "icons/svg/mystery-man.svg", nerve: pcNerve, chambers: _buildChambers(maxChambers, pcFilled), showNerve: (pc.actor?.isOwner || game.user.isGM), isWinner: drawWinner === pc.id } : null,
      npc: npc ? { name: npc.name, img: npc.actor?.img ?? "icons/svg/mystery-man.svg", nerve: npcNerve, chambers: _buildChambers(maxChambers, npcFilled), showNerve: game.user.isGM, isWinner: drawWinner === npc?.id } : null,
      phaseLabel: _phaseLabel(phase)
    };
  }

  _onRender(context, options) {
    const html = this.element;
    if (!html) return;
    Object.assign(html.style, { position: "fixed", top: "0", left: "0", width: "100vw", zIndex: "100", pointerEvents: "none" });
  }

  _onNPCTell(payload) {
    const tellEl = this.element?.querySelector(".showdown-tell");
    if (tellEl) {
      tellEl.textContent = payload.tell === "sweat" ? "💧" : payload.tell === "smirk" ? "😏" : "👀";
      tellEl.classList.add("showdown-tell-active");
      setTimeout(() => tellEl.classList.remove("showdown-tell-active"), 2000);
    }
  }
}

/* ============================================================ */
/*  ShowdownTracker                                              */
/* ============================================================ */

class ShowdownTracker extends HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  static instance = null;
  combat = null;

  static DEFAULT_OPTIONS = {
    id: "showdown-tracker",
    classes: ["showdown-tracker"],
    position: { width: 340, height: "auto" },
    window: { title: "⚔ SHOWDOWN", resizable: false, minimizable: true }
  };

  static PARTS = {
    tracker: { template: `modules/${MODULE_ID}/templates/showdown-tracker.hbs` }
  };

  static getPC(combat) {
    const id = combat.getFlag(MODULE_ID, "pcCombatantId");
    return id ? combat.combatants.get(id) : combat.combatants.find(c => c.actor?.hasPlayerOwner);
  }

  static getNPC(combat) {
    const id = combat.getFlag(MODULE_ID, "npcCombatantId");
    return id ? combat.combatants.get(id) : combat.combatants.find(c => !c.actor?.hasPlayerOwner);
  }

  static launch(combat) {
    if (this.instance) { this.instance.combat = combat; this.instance.render(true); }
    else { this.instance = new this(); this.instance.combat = combat; this.instance.render(true); }
    if (game.user.isGM) {
      ShowdownSocket.onBothDecisions((c, pcDec, npcDec) => this.instance?._resolveTensionRound(c, pcDec, npcDec));
      ShowdownSocket.onPCDrawResult((combatId, total, nat20) => this.instance?._onPCDrawResult(combatId, total, nat20));
      ShowdownSocket.onPCShotResult((combatId, atkTotal, dmgTotal, atkNat20) => this.instance?._onPCShotResult(combatId, atkTotal, dmgTotal, atkNat20));
    }
  }

  async close(options) { ShowdownTracker.instance = null; return super.close(options); }

  async _prepareContext() {
    const combat = this.combat ?? game.combat;
    if (!combat || !combat.getFlag(MODULE_ID, "isShowdown")) return { active: false };
    const phase = combat.getFlag(MODULE_ID, "phase") ?? "staredown";
    const tensionRound = combat.getFlag(MODULE_ID, "tensionRound") ?? 0;
    const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
    const pcNerve = pc?.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null, steeled: false };
    const npcNerve = npc?.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null, steeled: false };
    const pcDec = combat.getFlag(MODULE_ID, "pcDecision"), npcDec = combat.getFlag(MODULE_ID, "npcDecision");
    const bpr = game.settings.get(MODULE_ID, "nerveBonusPerRound");
    const maxChambers = 6;
    const pcFilled = Math.min(Math.floor(pcNerve.bonus / bpr), maxChambers);
    const npcFilled = Math.min(Math.floor(npcNerve.bonus / bpr), maxChambers);
    const shotPhase = combat.getFlag(MODULE_ID, "shotPhase") ?? "winner";
    const winnerId = combat.getFlag(MODULE_ID, "drawWinner");
    const loserId = combat.getFlag(MODULE_ID, "drawLoser");
    const winner = winnerId ? combat.combatants.get(winnerId) : null;
    const loser = loserId ? combat.combatants.get(loserId) : null;
    const currentShooter = shotPhase === "winner" ? winner : loser;
    const drawPhase = combat.getFlag(MODULE_ID, "drawPhase") ?? "ready";
    const exchangeCount = combat.getFlag(MODULE_ID, "exchangeCount") ?? 1;

    // Is this the PC's turn to shoot?
    const pcIsCurrent = currentShooter && pc && currentShooter.id === pc.id;
    const isPlayersTurnToShoot = pcIsCurrent && pc?.actor?.isOwner && !game.user.isGM;

    return {
      active: true, phase, tensionRound, maxRounds: game.settings.get(MODULE_ID, "maxTensionRounds"),
      isGM: game.user.isGM,
      isPC: pc?.actor?.isOwner && !game.user.isGM,
      isStaredown: phase === "staredown", isDraw: phase === "draw", isShot: phase === "shot",
      isWinnerShot: phase === "shot" && shotPhase === "winner",
      isLoserShot: phase === "shot" && shotPhase === "loser",
      isShotDone: phase === "shot" && shotPhase === "done",
      winnerName: winner?.name ?? "???",
      loserName: loser?.name ?? "???",
      currentShooterName: currentShooter?.name ?? "???",
      isPlayersTurnToShoot,
      drawPhase,
      isDrawReady: phase === "draw" && drawPhase === "ready",
      isDrawWaitingPC: phase === "draw" && drawPhase === "waitingPC",
      isDrawWaitingResolve: phase === "draw" && drawPhase === "resolving",
      exchangeCount,
      combatId: combat.id,
      pcNerveBonus: pcNerve.bonus ?? 0,
      npcNerveBonus: npcNerve.bonus ?? 0,
      pc: pc ? { id: pc.id, name: pc.name, img: pc.actor?.img ?? pc.img, nerve: pcNerve, chambers: _buildChambers(maxChambers, pcFilled), decisionMade: pcDec != null, showNerve: pc.actor?.isOwner || game.user.isGM } : null,
      npc: npc ? { id: npc.id, name: npc.name, img: npc.actor?.img ?? npc.img, nerve: npcNerve, chambers: _buildChambers(maxChambers, npcFilled), decisionMade: npcDec != null, showNerve: game.user.isGM } : null,
      phaseLabel: _phaseLabel(phase)
    };
  }

  _onRender(context, options) {
    const html = this.element;
    if (!html) return;
    html.querySelector("[data-action='advanceRound']")?.addEventListener("click", () => this._onAdvanceRound());
    html.querySelector("[data-action='npcHold']")?.addEventListener("click", () => this._onNPCDecision("hold"));
    html.querySelector("[data-action='npcDraw']")?.addEventListener("click", () => this._onNPCDecision("draw"));
    html.querySelector("[data-action='pcHold']")?.addEventListener("click", () => this._onPCDecision("hold"));
    html.querySelector("[data-action='pcDraw']")?.addEventListener("click", () => this._onPCDecision("draw"));
    html.querySelector("[data-action='endShowdown']")?.addEventListener("click", () => this._onEndShowdown());
    html.querySelector("[data-action='resolveDraw']")?.addEventListener("click", () => this._onResolveDraw());
    html.querySelector("[data-action='resolveShots']")?.addEventListener("click", () => this._onResolveShots());
  }

  /* ---- STAREDOWN PHASE ---- */

  async _onAdvanceRound() {
    if (!game.user.isGM) return;
    const combat = this.combat; if (!combat) return;
    const currentRound = (combat.getFlag(MODULE_ID, "tensionRound") ?? 0) + 1;
    const maxRounds = game.settings.get(MODULE_ID, "maxTensionRounds");
    await combat.setFlag(MODULE_ID, "pcDecision", null);
    await combat.setFlag(MODULE_ID, "npcDecision", null);
    await combat.setFlag(MODULE_ID, "tensionRound", currentRound);
    ShowdownAudio.playForAll("tick");
    ShowdownAudio.startTensionLoop(currentRound);
    // Start playlist music on the first round
    if (currentRound === 1) {
      ShowdownAudio.startPlaylistMusic();
    }
    if (game.settings.get(MODULE_ID, "enableCanvasZoom")) {
      const scale = Math.min(1.5 + (currentRound * 0.15), 3.0);
      const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
      const pcT = pc?.token?.object, npcT = npc?.token?.object;
      if (pcT && npcT) {
        ShowdownSocket.emit("ZOOM_TO", { x: (pcT.center.x + npcT.center.x) / 2, y: (pcT.center.y + npcT.center.y) / 2, scale });
      }
    }
    if (currentRound >= maxRounds) {
      await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-announce">⏰ <strong>Tension snaps!</strong> Both sides draw!</div>`, speaker: { alias: "Showdown!" } });
      await this._triggerDraw(combat);
      return;
    }

    // Get rotating save info for this round
    const save = ShowdownRolls.getSaveForRound(currentRound);
    const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
    const pcNerve = pc?.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null };
    const npcNerve = npc?.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null };
    const baseDC = game.settings.get(MODULE_ID, "nerveDCBase");

    // Atmospheric flavor text
    const atmosphere = _getAtmosphereText(currentRound);

    // Round announcement with save type
    await ChatMessage.implementation.create({
      content: `<div class="showdown-chat showdown-chat-announce">
        <div class="showdown-atmosphere">${atmosphere}</div>
        <strong>🎯 Tension Round ${currentRound}</strong> — <em>${save.label} Save</em>
        <div class="showdown-round-flavor" style="font-style:italic; color:#c4a96a; margin-top:4px;">"${save.flavor}"</div>
        <div style="margin-top:6px; font-size:0.9em;">
          ${pc?.name}: Nerve <strong>+${pcNerve.bonus}</strong>${pcNerve.isShaken ? " 😰 <em>Shaken</em>" : ""} | DC ${pcNerve.dc ?? baseDC}<br/>
          ${npc?.name}: Nerve <strong>+${npcNerve.bonus}</strong>${npcNerve.isShaken ? " 😰 <em>Shaken</em>" : ""} | DC ${npcNerve.dc ?? baseDC}
        </div>
      </div>`,
      speaker: { alias: "Showdown!" }
    });

    // NPC Hint for GM (whispered, only GM sees)
    const npcHint = ShowdownRolls.getNPCHint(npc, currentRound, npcNerve.dc ?? baseDC);
    await ChatMessage.implementation.create({
      content: `<div class="showdown-chat showdown-chat-gm-hint">
        🤖 <strong>NPC Hint — ${npc?.name}</strong>
        <div style="margin-top:4px;">Next check: <strong>${npcHint.save.label}</strong> (${npcHint.modStr})</div>
        <div>DC ${npcNerve.dc ?? baseDC} — needs <strong>${npcHint.needed}+</strong> on d20</div>
        <div style="color:${npcHint.riskColor}; font-weight:bold;">${npcHint.risk} (~${npcHint.chance}% to pass)</div>
        ${npcNerve.isShaken ? `<div style="margin-top:4px; color:#c4a96a;">⚡ Shaken — passing would be an epic comeback (+3 nerve!)</div>` : ""}
      </div>`,
      speaker: { alias: "Showdown!" },
      whisper: [game.user.id]
    });

    if (pc) ShowdownSocket.emit("PROMPT_PLAYER", { combatId: combat.id, pcActorId: pc.actor.id, round: currentRound });
    ShowdownSocket.emit("REFRESH_UI", {});
  }

  _onPCDecision(decision) {
    const combat = this.combat; if (!combat) return;
    ShowdownSocket.emit("PC_DECISION", { combatId: combat.id, decision });
    this.render();
  }

  async _onNPCDecision(decision) {
    if (!game.user.isGM) return;
    const combat = this.combat; if (!combat) return;
    await combat.setFlag(MODULE_ID, "npcDecision", decision);
    const pcDecision = combat.getFlag(MODULE_ID, "pcDecision");
    if (pcDecision != null) await this._resolveTensionRound(combat, pcDecision, decision);
    this.render();
  }

  async _resolveTensionRound(combat, pcDecision, npcDecision) {
    if (!game.user.isGM) return;
    const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
    if (!pc || !npc) return;
    const round = combat.getFlag(MODULE_ID, "tensionRound") ?? 1;
    const bpr = game.settings.get(MODULE_ID, "nerveBonusPerRound");
    if (pcDecision === "hold") await this._processHold(pc, round, bpr);
    else await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-draw-call">⚡ <strong>${pc.name}</strong> goes for it!</div>`, speaker: { alias: "Showdown!" } });
    if (npcDecision === "hold") await this._processHold(npc, round, bpr);
    else await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-draw-call">⚡ <strong>${npc.name}</strong> goes for it!</div>`, speaker: { alias: "Showdown!" } });
    if (pcDecision === "draw" || npcDecision === "draw") await this._triggerDraw(combat);
    else {
      // Show updated nerve bonuses
      const pcN = pc.getFlag(MODULE_ID, "nerve") ?? {};
      const npcN = npc.getFlag(MODULE_ID, "nerve") ?? {};
      const baseDC = game.settings.get(MODULE_ID, "nerveDCBase");
      await ChatMessage.implementation.create({
        content: `<div class="showdown-chat showdown-chat-nerve-status">
          📊 <strong>Nerve Update</strong><br/>
          ${pc.name}: <strong>+${pcN.bonus ?? 0}</strong> to draw${pcN.isShaken ? " 😰 Shaken" : ""}${pcN.steeled ? " 🔥 Steeled" : ""} (next DC: ${pcN.dc ?? baseDC})<br/>
          ${npc.name}: <strong>+${npcN.bonus ?? 0}</strong> to draw${npcN.isShaken ? " 😰 Shaken" : ""}${npcN.steeled ? " 🔥 Steeled" : ""} (next DC: ${npcN.dc ?? baseDC})
        </div>`,
        speaker: { alias: "Showdown!" }
      });
      ShowdownSocket.emit("ROUND_RESULT", { combatId: combat.id, round });
      ShowdownSocket.emit("REFRESH_UI", {});
    }
  }

  async _processHold(combatant, round, bpr) {
    const nerve = combatant.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false, dc: null, steeled: false };
    const baseDC = game.settings.get(MODULE_ID, "nerveDCBase");
    if (nerve.dc == null) nerve.dc = baseDC;

    await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-hold">✊ <strong>${combatant.name}</strong> holds steady...</div>`, speaker: { alias: "Showdown!" } });

    const result = await ShowdownRolls.nerveCheck(combatant, round);

    if (result.success) {
      if (result.wasShaken) {
        // EPIC COMEBACK — recovering from shaken
        nerve.isShaken = false;
        nerve.steeled = true;
        const comebackBonus = bpr + 1; // +3 instead of +2 for comeback
        nerve.bonus += comebackBonus;
        nerve.dc += 1; // Only +1 DC after comeback (adrenaline!)
        ShowdownAudio.playForAll("tick"); // Extra dramatic tick
        await ChatMessage.implementation.create({
          content: `<div class="showdown-chat showdown-chat-nerve-comeback">
            🔥 <strong>${combatant.name}</strong> STEELS THEIR NERVE!
            <div style="margin-top:4px;">Epic comeback! +${comebackBonus} nerve! (Total: +${nerve.bonus})</div>
            <div style="font-style:italic; color:#c4a96a; margin-top:4px;">"Not today..."</div>
          </div>`,
          speaker: { alias: "Showdown!" }
        });
      } else {
        // Normal success
        nerve.bonus += bpr;
        nerve.dc += 2; // DC goes up by 2 on pass
        await ChatMessage.implementation.create({
          content: `<div class="showdown-chat showdown-chat-nerve-gain">💪 <strong>${combatant.name}</strong> gains +${bpr} nerve! (Total: +${nerve.bonus} to draw)</div>`,
          speaker: { alias: "Showdown!" }
        });
      }
    } else {
      // FAILURE — shaken, lose bonus, DC spikes
      const lostBonus = nerve.bonus;
      nerve.isShaken = true;
      nerve.steeled = false;
      nerve.bonus = 0;
      nerve.dc += 4; // DC goes up by 4 on fail!
      ShowdownAudio.playForAll("flinch");
      await ChatMessage.implementation.create({
        content: `<div class="showdown-chat showdown-chat-nerve-loss">
          😰 <strong>${combatant.name}</strong> flinches!
          ${lostBonus > 0 ? `<div style="margin-top:4px;">Lost <strong>+${lostBonus}</strong> nerve bonus!</div>` : ""}
          <div style="margin-top:4px; color:#888;">Shaken — but can recover with a clutch check...</div>
        </div>`,
        speaker: { alias: "Showdown!" }
      });
    }

    await combatant.setFlag(MODULE_ID, "nerve", nerve);

    // NPC Tell — random chance after each hold
    if (!combatant.actor?.hasPlayerOwner && Math.random() < 0.5) {
      const tells = ["sweat", "smirk", "twitch"];
      const tell = result.success ? "smirk" : (Math.random() < 0.5 ? "sweat" : "twitch");
      ShowdownSocket.emit("NPC_TELL", { tell });
    }
  }

  async _triggerDraw(combat) {
    const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
    const pcNerve = pc?.getFlag(MODULE_ID, "nerve") ?? {};
    const npcNerve = npc?.getFlag(MODULE_ID, "nerve") ?? {};
    const pcBonus = pcNerve.bonus ?? 0;
    const npcBonus = npcNerve.bonus ?? 0;

    await ChatMessage.implementation.create({
      content: `<div class="showdown-chat showdown-chat-announce">
        ⚡ <strong>THE DRAW!</strong><br/>
        ${pc?.name}: 1d20 + DEX${pcBonus > 0 ? ` + <strong>${pcBonus}</strong> nerve` : ""}${pcNerve.isShaken ? " (shaken)" : ""}${pcNerve.steeled ? " 🔥" : ""}<br/>
        ${npc?.name}: 1d20 + DEX${npcBonus > 0 ? ` + <strong>${npcBonus}</strong> nerve` : ""}${npcNerve.isShaken ? " (shaken)" : ""}${npcNerve.steeled ? " 🔥" : ""}
      </div>`,
      speaker: { alias: "Showdown!" }
    });

    await combat.setFlag(MODULE_ID, "phase", "draw");
    await combat.setFlag(MODULE_ID, "drawPhase", "ready");
    await ShowdownAudio.playDrawSequence();
    ShowdownSocket.emit("PHASE_CHANGE", { combatId: combat.id, phase: "draw" });
  }

  /* ---- DRAW PHASE ---- */

  async _onResolveDraw() {
    if (!game.user.isGM) return;
    const combat = this.combat; if (!combat) return;
    const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
    if (!pc || !npc) return;

    // GM rolls NPC's draw first
    const npcDraw = await ShowdownRolls.drawRoll(npc);
    const npcN = npc.getFlag(MODULE_ID, "nerve") ?? {};
    npcN.drawResult = npcDraw.total; npcN.drawNat20 = npcDraw.nat20;
    await npc.setFlag(MODULE_ID, "nerve", npcN);
    await combat.setFlag(MODULE_ID, "npcDrawTotal", npcDraw.total);
    await combat.setFlag(MODULE_ID, "npcDrawNat20", npcDraw.nat20);

    // Prompt the player to roll their own draw
    await combat.setFlag(MODULE_ID, "drawPhase", "waitingPC");
    const pcNerve = pc.getFlag(MODULE_ID, "nerve") ?? {};
    const pcBonus = pcNerve.bonus ?? 0;
    ShowdownSocket.emit("PROMPT_PLAYER_DRAW", { combatId: combat.id, pcActorId: pc.actor.id, nerveBonus: pcBonus });
    ShowdownSocket.emit("REFRESH_UI", {});
  }

  async _onPCDrawResult(combatId, total, nat20) {
    if (!game.user.isGM) return;
    const combat = game.combats.get(combatId); if (!combat) return;
    const pc = ShowdownTracker.getPC(combat), npc = ShowdownTracker.getNPC(combat);
    if (!pc || !npc) return;

    const pcN = pc.getFlag(MODULE_ID, "nerve") ?? {};
    pcN.drawResult = total; pcN.drawNat20 = nat20;
    await pc.setFlag(MODULE_ID, "nerve", pcN);

    const npcTotal = combat.getFlag(MODULE_ID, "npcDrawTotal") ?? 0;
    const npcNat20 = combat.getFlag(MODULE_ID, "npcDrawNat20") ?? false;

    const winner = total >= npcTotal ? pc : npc;
    const loser = winner === pc ? npc : pc;
    await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-draw-result">💨 <strong>${winner.name}</strong> draws first!<div class="showdown-draw-totals">${pc.name}: <strong>${total}</strong> vs ${npc.name}: <strong>${npcTotal}</strong></div></div>`, speaker: { alias: "Showdown!" } });
    await combat.setFlag(MODULE_ID, "drawWinner", winner.id);
    await combat.setFlag(MODULE_ID, "drawLoser", loser.id);
    ShowdownSocket.emit("DRAW_RESULTS", { combatId: combat.id, winnerId: winner.id });

    await combat.setFlag(MODULE_ID, "phase", "shot");
    await combat.setFlag(MODULE_ID, "shotPhase", "winner");
    await combat.setFlag(MODULE_ID, "exchangeCount", 1);
    ShowdownSocket.emit("PHASE_CHANGE", { combatId: combat.id, phase: "shot" });
  }

  /* ---- SHOT PHASE ---- */

  async _onResolveShots() {
    if (!game.user.isGM) return;
    const combat = this.combat; if (!combat) return;
    const shotPhase = combat.getFlag(MODULE_ID, "shotPhase") ?? "winner";
    const winnerId = combat.getFlag(MODULE_ID, "drawWinner");
    const loserId = combat.getFlag(MODULE_ID, "drawLoser");
    const winner = combat.combatants.get(winnerId);
    const loser = combat.combatants.get(loserId);
    if (!winner || !loser) return;

    const shooter = shotPhase === "winner" ? winner : loser;
    const target = shotPhase === "winner" ? loser : winner;
    const pc = ShowdownTracker.getPC(combat);

    // Is the PC the current shooter? If so, prompt them
    if (shooter.id === pc?.id) {
      const sN = shooter.getFlag(MODULE_ID, "nerve") ?? {};
      const tN = target.getFlag(MODULE_ID, "nerve") ?? {};
      const drawAdv = ShowdownRolls.getDrawAdvantage(sN.drawResult ?? 0, tN.drawResult ?? 0);
      ShowdownSocket.emit("PROMPT_PLAYER_SHOT", {
        combatId: combat.id, pcActorId: pc.actor.id,
        drawAdvantage: drawAdv, drawTotal: sN.drawResult ?? 0, drawNat20: sN.drawNat20 ?? false
      });
      return;
    }

    // NPC shoots — GM rolls
    await this._resolveNPCShot(combat, shooter, target, shotPhase);
  }

  async _resolveNPCShot(combat, shooter, target, shotPhase) {
    const sN = shooter.getFlag(MODULE_ID, "nerve") ?? {};
    const tN = target.getFlag(MODULE_ID, "nerve") ?? {};
    const drawAdv = ShowdownRolls.getDrawAdvantage(sN.drawResult ?? 0, tN.drawResult ?? 0);

    // Check if weapon already selected
    let weaponId = combat.getFlag(MODULE_ID, `weapon_${shooter.id}`);
    let weapon = weaponId ? shooter.actor.items.get(weaponId) : null;

    if (!weapon) {
      // GM picks NPC's firearm
      weapon = await _pickWeaponDialog(shooter.actor, `${shooter.name}'s Weapon`);
      if (weapon) await combat.setFlag(MODULE_ID, `weapon_${shooter.id}`, weapon.id);
    }

    if (!weapon) {
      ui.notifications.warn(`${shooter.name} has no weapon selected. Using generic roll.`);
      // Fallback to generic
      const data = shooter.actor.getRollData();
      const formula = drawAdv === "advantage" ? "2d20kh + @abilities.dex.mod" : drawAdv === "disadvantage" ? "2d20kl + @abilities.dex.mod" : "1d20 + @abilities.dex.mod";
      const atkRoll = new Roll(formula, data); await atkRoll.evaluate();
      const dmgRoll = new Roll("1d10 + @abilities.dex.mod", data); await dmgRoll.evaluate();
      await atkRoll.toMessage({ speaker: ChatMessage.getSpeaker({ actor: shooter.actor }), flavor: `🔫 ${shooter.name} fires!` });
      await dmgRoll.toMessage({ speaker: ChatMessage.getSpeaker({ actor: shooter.actor }), flavor: `💥 Damage!` });
      await this._resolveHit(combat, shooter, target, atkRoll.total, dmgRoll.total, shotPhase);
      return;
    }

    ShowdownAudio.playGunshot(true);
    const shot = await ShowdownRolls.shotWithWeapon(shooter, target, weapon, drawAdv, sN.drawResult ?? 0, sN.drawNat20 ?? false);
    await this._resolveHit(combat, shooter, target, shot.atkTotal, shot.dmgTotal, shotPhase);
  }

  async _onPCShotResult(combatId, atkTotal, dmgTotal, atkNat20) {
    if (!game.user.isGM) return;
    const combat = game.combats.get(combatId); if (!combat) return;
    const shotPhase = combat.getFlag(MODULE_ID, "shotPhase") ?? "winner";
    const winnerId = combat.getFlag(MODULE_ID, "drawWinner");
    const loserId = combat.getFlag(MODULE_ID, "drawLoser");
    const shooter = shotPhase === "winner" ? combat.combatants.get(winnerId) : combat.combatants.get(loserId);
    const target = shotPhase === "winner" ? combat.combatants.get(loserId) : combat.combatants.get(winnerId);
    if (!shooter || !target) return;
    await this._resolveHit(combat, shooter, target, atkTotal, dmgTotal, shotPhase);
  }

  async _resolveHit(combat, shooter, target, atkTotal, dmgTotal, shotPhase) {
    const ac = target.actor?.system?.attributes?.ac?.value ?? 10;
    const hit = atkTotal >= ac;

    let hitMsg = "";
    if (hit) {
      await _applyDamage(target.actor, dmgTotal);
      const remainingHp = target.actor?.system?.attributes?.hp?.value ?? "?";
      hitMsg = `<div class="showdown-hit">💥 HIT! Damage: <strong>${dmgTotal}</strong> — ${target.name} has <strong>${remainingHp} HP</strong> remaining</div>`;
      await combat.setFlag(MODULE_ID, "winnerHitThisExchange", true);
    } else {
      hitMsg = `<div class="showdown-miss">💨 MISS! The bullet whizzes past.</div>`;
      ShowdownAudio.playGunshot(false);
    }

    const shotLabel = shotPhase === "winner" ? "fires first" : "fires back";
    await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-resolution">🔫 <strong>${shooter.name}</strong> ${shotLabel}!<br/>Attack: <strong>${atkTotal}</strong> vs AC ${ac}${hitMsg}</div>`, speaker: { alias: "Showdown!" } });

    // Check if target is actually dead
    const targetHp = target.actor?.system?.attributes?.hp?.value ?? 0;
    if (hit && targetHp <= 0) {
      await this._showWinner(combat, shooter, target, "kill");
      return;
    }

    if (shotPhase === "winner" && hit) {
      // First hit landed but didn't kill — give GM a choice!
      await this._showGMFinishChoice(combat, shooter, target);
      return;
    }

    if (shotPhase === "winner" && !hit) {
      // Winner missed — move to loser's return shot
      await combat.setFlag(MODULE_ID, "shotPhase", "loser");
      await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-announce">🔫 <strong>${combat.combatants.get(combat.getFlag(MODULE_ID, "drawLoser"))?.name}</strong> returns fire!</div>`, speaker: { alias: "Showdown!" } });
      ShowdownSocket.emit("REFRESH_UI", {});
      return;
    }

    // Loser's shot phase
    if (shotPhase === "loser") {
      if (hit) {
        // Loser hit the winner — give GM choice too
        await this._showGMFinishChoice(combat, shooter, target);
        return;
      }
      // Loser missed too
      const winnerHit = combat.getFlag(MODULE_ID, "winnerHitThisExchange");
      if (!winnerHit) {
        // Both missed — reload and go again
        const exchange = (combat.getFlag(MODULE_ID, "exchangeCount") ?? 1) + 1;
        await combat.setFlag(MODULE_ID, "exchangeCount", exchange);
        await combat.setFlag(MODULE_ID, "shotPhase", "winner");
        await combat.setFlag(MODULE_ID, "winnerHitThisExchange", false);
        await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-announce">🔄 Both shots miss! The duelists reload... <strong>Exchange ${exchange}!</strong></div>`, speaker: { alias: "Showdown!" } });
        ShowdownSocket.emit("REFRESH_UI", {});
        return;
      }
      // Winner hit earlier, loser missed — winner wins
      const winnerId = combat.getFlag(MODULE_ID, "drawWinner");
      const winner = combat.combatants.get(winnerId);
      const loser = combat.combatants.get(combat.getFlag(MODULE_ID, "drawLoser"));
      await this._showWinner(combat, winner, loser, "outshot");
    }
  }

  /** GM gets to choose: dramatic one-shot finish or lethal back-and-forth */
  async _showGMFinishChoice(combat, shooter, target) {
    new foundry.applications.api.DialogV2({
      window: { title: "🎬 How Does It End?" },
      content: `<div style="padding:12px; text-align:center;">
        <p style="font-size:1.1em; margin-bottom:12px;"><strong>${shooter.name}</strong> hit <strong>${target.name}</strong>!</p>
        <p style="margin-bottom:8px;">How should this play out?</p>
      </div>`,
      buttons: [
        { action: "dramatic", label: "🎬 Dramatic Finish", callback: async () => {
          // First blood wins — target drops dramatically
          await ChatMessage.implementation.create({
            content: `<div class="showdown-chat showdown-chat-announce showdown-dramatic">
              🎬 <strong>${target.name}</strong> staggers... clutches the wound...
              <div style="margin-top:6px; font-size:1.1em;">and <strong>drops to the dirt.</strong></div>
              <div style="margin-top:4px; font-style:italic; color:#c4a96a;">"${_getDefeatQuote()}"</div>
            </div>`,
            speaker: { alias: "Showdown!" }
          });
          await this._showWinner(combat, shooter, target, "dramatic");
        }},
        { action: "lethal", label: "💀 Lethal Duel", callback: async () => {
          // Continue to return fire
          const shotPhase = combat.getFlag(MODULE_ID, "shotPhase") ?? "winner";
          if (shotPhase === "winner") {
            await combat.setFlag(MODULE_ID, "shotPhase", "loser");
            await ChatMessage.implementation.create({
              content: `<div class="showdown-chat showdown-chat-announce">🔫 <strong>${target.name}</strong> grits their teeth and returns fire!</div>`,
              speaker: { alias: "Showdown!" }
            });
            ShowdownSocket.emit("REFRESH_UI", {});
          } else {
            // Loser just hit the winner during their return shot — exchange continues
            const exchange = (combat.getFlag(MODULE_ID, "exchangeCount") ?? 1) + 1;
            await combat.setFlag(MODULE_ID, "exchangeCount", exchange);
            await combat.setFlag(MODULE_ID, "shotPhase", "winner");
            await combat.setFlag(MODULE_ID, "winnerHitThisExchange", false);
            await ChatMessage.implementation.create({
              content: `<div class="showdown-chat showdown-chat-announce">🔄 Both duelists are still standing! <strong>Exchange ${exchange}!</strong></div>`,
              speaker: { alias: "Showdown!" }
            });
            ShowdownSocket.emit("REFRESH_UI", {});
          }
        }}
      ],
      modal: true, rejectClose: false
    }).render(true);
  }

  /** Show the winner screen on all clients */
  async _showWinner(combat, winner, loser, finishType) {
    await combat.setFlag(MODULE_ID, "shotPhase", "done");
    await combat.setFlag(MODULE_ID, "showdownWinner", winner.id);

    // Stop the duel music
    ShowdownAudio.stopTensionLoop();
    ShowdownAudio.stopPlaylistMusic();

    // Determine if the PC won
    const pc = ShowdownTracker.getPC(combat);
    const pcWon = pc ? (winner.id === pc.id) : true;

    // Play win or loss sting
    if (pcWon) {
      ShowdownAudio.playForAll("winner");
    } else {
      ShowdownAudio.playForAll("loser");
    }

    const winnerImg = winner.actor?.img ?? winner.img ?? "icons/svg/mystery-man.svg";
    const loserImg = loser.actor?.img ?? loser.img ?? "icons/svg/mystery-man.svg";

    // Broadcast winner screen to all clients
    ShowdownSocket.emit("WINNER_SCREEN", {
      winnerName: winner.name,
      loserName: loser.name,
      winnerImg,
      loserImg,
      finishType,
      pcWon
    });

    // Announce in chat
    const finishFlavor = {
      kill: `☠️ <strong>${loser.name}</strong> is slain! <strong>${winner.name}</strong> stands victorious!`,
      dramatic: `🎬 <strong>${winner.name}</strong> wins the Showdown!`,
      outshot: `🎯 <strong>${winner.name}</strong> outdraws and outguns <strong>${loser.name}</strong>!`
    }[finishType] ?? `${winner.name} wins!`;

    await ChatMessage.implementation.create({
      content: `<div class="showdown-chat showdown-chat-winner">🏆 ${finishFlavor}</div>`,
      speaker: { alias: "Showdown!" }
    });

    ShowdownSocket.emit("REFRESH_UI", {});
  }

  async _onEndShowdown() {
    if (!game.user.isGM) return;
    const combat = this.combat; if (!combat) return;
    await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-announce">The dust settles...</div>`, speaker: { alias: "Showdown!" } });
    ShowdownAudio.stopTensionLoop();
    ShowdownAudio.stopPlaylistMusic();
    ShowdownSocket.emit("REMOVE_LETTERBOX", {});
    ShowdownSocket.emit("ZOOM_RESET", {});
    await combat.unsetFlag(MODULE_ID, "isShowdown");
    ShowdownSocket.emit("SHOWDOWN_END", { combatId: combat.id });
    if (ShowdownHUD.instance) ShowdownHUD.instance.close();
    this.close();
  }
}

/* ============================================================ */
/*  Letterbox / Zoom / Cleanup — local functions via socket      */
/* ============================================================ */

function _showLetterboxLocal() {
  if (!game.settings.get(MODULE_ID, "enableLetterbox")) return;
  if (document.getElementById("showdown-letterbox")) return;
  const el = document.createElement("div");
  el.id = "showdown-letterbox";
  el.innerHTML = `<div class="showdown-letterbox-bar showdown-letterbox-top"></div><div class="showdown-letterbox-bar showdown-letterbox-bottom"></div>`;
  document.body.appendChild(el);
}

function _removeLetterboxLocal() { document.getElementById("showdown-letterbox")?.remove(); }

function _zoomToLocal(payload) {
  if (!game.settings.get(MODULE_ID, "enableCanvasZoom")) return;
  canvas.animatePan({ x: payload.x, y: payload.y, scale: payload.scale ?? 1.5, duration: payload.duration ?? 2000 });
}

function _zoomResetLocal() {
  if (!game.settings.get(MODULE_ID, "enableCanvasZoom")) return;
  canvas.animatePan({ scale: 1.0, duration: 1000 });
}

function _cleanupShowdown() {
  ShowdownAudio.stopTensionLoop();
  ShowdownAudio.stopPlaylistMusic();
  _removeLetterboxLocal();
  _removePanicButton();
  _removeWinnerScreen();
  if (ShowdownHUD.instance) ShowdownHUD.instance.close();
  if (ShowdownTracker.instance) ShowdownTracker.instance.close();
}

/** Full-screen cinematic winner announcement on ALL clients */
function _showWinnerScreen(payload) {
  const { winnerName, loserName, winnerImg, loserImg, finishType, pcWon } = payload;
  _removeWinnerScreen();

  const tagline = {
    kill: "SLAIN",
    dramatic: "DEFEATED",
    outshot: "OUTGUNNED"
  }[finishType] ?? "DEFEATED";

  // Pick phrase based on whether the PC won or lost
  const winPhrases = [
    "The dust settles. You're still standing.",
    "Justice was quicker today.",
    "One shot. One legend.",
    "Eberron remembers your name.",
    "Another outlaw bites the dust.",
    "You drew. They fell.",
    "Only one gun smoked today."
  ];
  const losePhrases = [
    "Your legend ends here.",
    "You were fast. Just not fast enough.",
    "The dust claims another.",
    "High noon. Final mistake.",
    "Your gun falls silent.",
    "You drew… and lost.",
    "The sun sets on you.",
    "Another body for the sand."
  ];
  const phrases = pcWon ? winPhrases : losePhrases;
  const resultPhrase = phrases[Math.floor(Math.random() * phrases.length)];

  const el = document.createElement("div");
  el.id = "showdown-winner-screen";
  el.className = "showdown-winner-screen";
  el.innerHTML = `
    <div class="showdown-winner-backdrop"></div>

    <!-- Decorative stars -->
    <div class="showdown-winner-deco showdown-winner-deco-left">✦</div>
    <div class="showdown-winner-deco showdown-winner-deco-right">✦</div>

    <!-- Loser side -->
    <div class="showdown-winner-panel showdown-winner-panel-loser">
      <div class="showdown-winner-portrait-frame showdown-winner-frame-loser">
        <img src="${loserImg}" alt="${loserName}" class="showdown-winner-portrait showdown-portrait-loser-img" />
        <div class="showdown-winner-x">✖</div>
      </div>
      <div class="showdown-winner-name showdown-winner-loser-name">${loserName}</div>
      <div class="showdown-winner-tag showdown-winner-loser-tag">${tagline}</div>
    </div>

    <!-- Center piece -->
    <div class="showdown-winner-center">
      <div class="showdown-winner-burst"></div>
      <div class="showdown-winner-vs-text">SHOWDOWN</div>
      <div class="showdown-winner-result-text">${resultPhrase}</div>
    </div>

    <!-- Winner side -->
    <div class="showdown-winner-panel showdown-winner-panel-victor">
      <div class="showdown-winner-portrait-frame showdown-winner-frame-victor">
        <img src="${winnerImg}" alt="${winnerName}" class="showdown-winner-portrait showdown-portrait-winner-img" />
        <div class="showdown-winner-crown">★</div>
      </div>
      <div class="showdown-winner-name showdown-winner-victor-name">${winnerName}</div>
      <div class="showdown-winner-tag showdown-winner-victor-tag">WINS</div>
    </div>

    <!-- Bottom banner -->
    <div class="showdown-winner-banner">
      <div class="showdown-winner-banner-inner">THE SHOWDOWN IS OVER</div>
    </div>

    <div class="showdown-winner-dismiss">Click anywhere to dismiss</div>
  `;
  el.addEventListener("click", () => _removeWinnerScreen());
  document.body.appendChild(el);

  // Auto-dismiss after 20 seconds (slower pace)
  setTimeout(() => _removeWinnerScreen(), 20000);
}

function _removeWinnerScreen() {
  document.getElementById("showdown-winner-screen")?.remove();
}

/** Random defeat flavor quotes for dramatic finishes */
function _getDefeatQuote() {
  const quotes = [
    "Should've drawn faster...",
    "Tell my mother... I almost won.",
    "You... you're faster than they said.",
    "I knew this day would come.",
    "The sun was... in my eyes...",
    "Buy me a drink... in the next life.",
    "Reckon I earned this...",
    "That's... a fine piece you got there...",
    "At least... I didn't flinch.",
    "You win this round, stranger.",
    "My gun hand... wasn't what it used to be.",
    "Fair... fair enough.",
    "Guess the devil's... dealing me in.",
    "I always was... second fastest.",
  ];
  return quotes[Math.floor(Math.random() * quotes.length)];
}

function _refreshUI() {
  if (ShowdownTracker.instance) ShowdownTracker.instance.render();
  if (ShowdownHUD.instance) ShowdownHUD.instance.render();
}

function _onPhaseChange(payload) {
  Hooks.callAll("showdownPhaseChange", payload);
  _refreshUI();
}

function _onShowdownStart(payload) {
  const { combatId } = payload;
  const combat = game.combats.get(combatId);
  if (!combat) { console.warn("Showdown! | Could not find combat:", combatId); return; }
  console.log("Showdown! | Launching UI for showdown", combatId);
  ShowdownHUD.launch(combat);
  ShowdownTracker.launch(combat);
}

function _phaseLabel(phase) {
  return { staredown: "THE STAREDOWN", draw: "THE DRAW", shot: "THE SHOT", resolution: "RESOLUTION" }[phase] ?? phase.toUpperCase();
}

/** Random atmospheric flavor text for staredown rounds */
function _getAtmosphereText(round) {
  const pool = [
    // Early tension
    ["The wind dies down... silence.", "A crow caws somewhere in the distance.", "Dust swirls between the two figures.", "The townsfolk have cleared the street.", "A dog barks, then goes quiet.", "The saloon doors creak in the breeze."],
    // Building tension
    ["A bead of sweat runs down a temple.", "The clock tower ticks... loudly.", "Someone's hand twitches near their holster.", "The sun beats down. No shade here.", "A horse whinnies nervously at the hitching post.", "The air feels thick enough to cut."],
    // High tension
    ["Hearts are pounding now.", "Time seems to slow to a crawl.", "Every muscle is coiled like a rattlesnake.", "The world narrows to just two sets of eyes.", "A tumbleweed rolls past. Nobody blinks.", "Even the wind is holding its breath."],
    // Extreme tension
    ["This is it. Someone's gonna break.", "Fingers hover over cold steel.", "The moment stretches into eternity.", "Someone's going to move. Any second now...", "The tension could shatter glass.", "Death hangs in the air like gun smoke."],
    // Final round
    ["NOW OR NEVER.", "Steel and nerve. That's all that's left.", "The world holds its breath...", "One heartbeat. Then another. Then—", "Everything comes down to this moment.", "The clock strikes. It's time."]
  ];
  const tier = Math.min(round - 1, pool.length - 1);
  const options = pool[tier];
  return options[Math.floor(Math.random() * options.length)];
}

function _buildChambers(max, filled) {
  const arr = [];
  for (let i = 0; i < max; i++) arr.push({ loaded: i < filled });
  return arr;
}

async function _applyDamage(actor, amount) {
  if (!actor) return;
  try {
    if (typeof actor.applyDamage === "function") {
      await actor.applyDamage(amount);
      console.log(`Showdown! | Applied ${amount} damage to ${actor.name} via applyDamage()`);
      return;
    }
    const hp = actor.system?.attributes?.hp;
    if (hp != null) {
      const newHp = Math.max(0, (hp.value ?? 0) - amount);
      await actor.update({ "system.attributes.hp.value": newHp });
      console.log(`Showdown! | Applied ${amount} damage to ${actor.name}: ${hp.value} → ${newHp}`);
    }
  } catch (err) {
    console.error(`Showdown! | Failed to apply damage to ${actor.name}:`, err);
    ui.notifications.warn(`Could not auto-apply ${amount} damage to ${actor.name}. Apply manually.`);
  }
}

/* ============================================================ */
/*  Player Dialog Functions                                      */
/* ============================================================ */

function _showPlayerDecisionDialog(combatId, round) {
  const combat = game.combats.get(combatId); if (!combat) return;
  const pcId = combat.getFlag(MODULE_ID, "pcCombatantId");
  const pc = pcId ? combat.combatants.get(pcId) : null;
  if (!pc) return;
  const nerve = pc.getFlag(MODULE_ID, "nerve") ?? { bonus: 0, isShaken: false };
  const nerveBonus = nerve.bonus ?? 0;
  const save = ShowdownRolls.getSaveForRound(round);
  const mod = pc.actor?.system?.abilities?.[save.ability]?.mod ?? 0;
  const modStr = mod >= 0 ? `+${mod}` : `${mod}`;
  const dc = nerve.dc ?? game.settings.get(MODULE_ID, "nerveDCBase");
  const bpr = game.settings.get(MODULE_ID, "nerveBonusPerRound");

  let statusLine = "";
  if (nerve.isShaken) {
    statusLine = `<p style="color:#c4a96a; font-weight:bold;">😰 You're Shaken — but a successful check means an EPIC COMEBACK (+${bpr + 1} nerve!)</p>`;
  }

  new foundry.applications.api.DialogV2({
    window: { title: `🤠 Your Move, ${pc.name}!` },
    content: `<div style="padding:8px; text-align:center;">
      <p style="font-size:1.1em; margin-bottom:8px;"><em>${save.flavor}</em></p>
      <p><strong>Tension Round ${round}</strong> — <strong>${save.label} Save</strong> (DC ${dc})</p>
      <p>Your ${save.label}: <strong>${modStr}</strong> | Nerve Bonus: <strong>+${nerveBonus}</strong></p>
      ${statusLine}
      <hr style="border-color:#555; margin:8px 0;"/>
      <p style="font-size:0.85em; color:#888;">
        <strong>Hold</strong> = ${save.label} save (DC ${dc}). Pass: +${nerve.isShaken ? (bpr + 1) : bpr} nerve. Fail: lose all nerve, become shaken.<br/>
        <strong>Draw</strong> = End the staredown. Both sides roll to draw!
      </p>
    </div>`,
    buttons: [
      { action: "hold", label: "✊ Hold Steady", callback: () => { ShowdownSocket.emit("PC_DECISION", { combatId, decision: "hold" }); }},
      { action: "draw", label: "⚡ Go for It!", callback: () => { ShowdownSocket.emit("PC_DECISION", { combatId, decision: "draw" }); }}
    ],
    modal: true, rejectClose: false
  }).render(true);
}

function _showPlayerDrawDialog(combatId, nerveBonus) {
  const combat = game.combats.get(combatId); if (!combat) return;
  const pcId = combat.getFlag(MODULE_ID, "pcCombatantId");
  const pc = pcId ? combat.combatants.get(pcId) : null;
  if (!pc) return;
  new foundry.applications.api.DialogV2({
    window: { title: `⚡ DRAW! — ${pc.name}` },
    content: `<div style="padding:8px; text-align:center;">
      <p style="font-size:1.3em; font-weight:bold; margin-bottom:8px;">⚡ DRAW!</p>
      <p>Roll: <strong>1d20 + DEX${nerveBonus > 0 ? ` + ${nerveBonus} (nerve)` : ""}</strong></p>
      <p style="font-size:0.85em; color:#888; margin-top:8px;">Higher draw = shoot first with advantage!</p>
    </div>`,
    buttons: [
      { action: "draw", label: "🎲 Roll Draw!", default: true, callback: async () => {
        const drawResult = await ShowdownRolls.drawRoll(pc);
        ShowdownSocket.emit("PC_DRAW_RESULT", { combatId, total: drawResult.total, nat20: drawResult.nat20 });
      }}
    ],
    modal: true, rejectClose: false
  }).render(true);
}

async function _showPlayerShotDialog(combatId, drawAdvantage, drawTotal, drawNat20) {
  const combat = game.combats.get(combatId); if (!combat) return;
  const pcId = combat.getFlag(MODULE_ID, "pcCombatantId");
  const pc = pcId ? combat.combatants.get(pcId) : null;
  if (!pc) return;
  const winnerId = combat.getFlag(MODULE_ID, "drawWinner");
  const loserId = combat.getFlag(MODULE_ID, "drawLoser");
  const targetId = (pc.id === winnerId) ? loserId : winnerId;
  const target = targetId ? combat.combatants.get(targetId) : null;

  // Check if weapon already chosen
  let weaponId = combat.getFlag(MODULE_ID, `weapon_${pc.id}`);
  let weapon = weaponId ? pc.actor.items.get(weaponId) : null;

  if (!weapon) {
    weapon = await _pickWeaponDialog(pc.actor, `Choose Your Weapon, ${pc.name}!`);
    if (weapon) {
      // Store weapon choice — send to GM via socket since player can't set flags
      ShowdownSocket.emit("SET_WEAPON", { combatId, combatantId: pc.id, weaponId: weapon.id });
    }
  }

  if (!weapon) {
    ui.notifications.warn("No firearm selected!");
    return;
  }

  const advLabel = drawAdvantage === "advantage" ? "⚡ You have ADVANTAGE (faster draw!)" : drawAdvantage === "disadvantage" ? "🐌 You have DISADVANTAGE (slower draw)" : "Normal attack roll";
  const dmgParts = weapon.system?.damage?.base;
  const dmgDesc = dmgParts ? `${dmgParts.number ?? 1}d${dmgParts.denomination ?? 6}` : (weapon.system?.damage?.parts?.[0]?.[0] ?? "?");

  new foundry.applications.api.DialogV2({
    window: { title: `🔫 FIRE! — ${pc.name}` },
    content: `<div style="padding:8px; text-align:center;">
      <p style="font-size:1.3em; font-weight:bold; margin-bottom:8px;">🔫 Take Your Shot!</p>
      <p>Weapon: <strong>${weapon.name}</strong> (${dmgDesc})</p>
      <p>Target: <strong>${target?.name ?? "???"}</strong></p>
      <p>${advLabel}</p>
      <p style="font-size:0.85em; color:#888; margin-top:4px;">Draw total: ${drawTotal}${drawNat20 ? " 🎯 NAT 20!" : ""}</p>
    </div>`,
    buttons: [
      { action: "fire", label: `🔫 Fire ${weapon.name}!`, default: true, callback: async () => {
        ShowdownAudio.playGunshot(true);
        const shot = await ShowdownRolls.shotWithWeapon(pc, target, weapon, drawAdvantage, drawTotal, drawNat20);
        ShowdownSocket.emit("PC_SHOT_RESULT", { combatId, atkTotal: shot.atkTotal, dmgTotal: shot.dmgTotal, atkNat20: shot.atkNat20 });
      }}
    ],
    modal: true, rejectClose: false
  }).render(true);
}

/**
 * Weapon picker dialog — shows all firearms (items with Firearm property).
 * Falls back to any ranged weapon if no firearms found.
 * Returns the selected weapon Item, or null if cancelled.
 */
async function _pickWeaponDialog(actor, title = "Choose Your Weapon") {
  const firearms = ShowdownRolls.getFirearms(actor);
  if (firearms.length === 0) {
    ui.notifications.warn(`${actor.name} has no firearms or ranged weapons!`);
    return null;
  }
  // Auto-select if only one firearm
  if (firearms.length === 1) {
    console.log(`Showdown! | Auto-selected weapon: ${firearms[0].name}`);
    return firearms[0];
  }
  // Show picker
  const options = firearms.map(w => {
    const dmg = w.system?.damage?.base
      ? `${w.system.damage.base.number ?? 1}d${w.system.damage.base.denomination ?? 6}`
      : (w.system?.damage?.parts?.[0]?.[0] ?? "?");
    const atkBonus = w.system?.attack?.bonus ?? "";
    return `<option value="${w.id}">${w.name} (${dmg}${atkBonus ? `, +${atkBonus}` : ""})</option>`;
  }).join("");

  return new Promise((resolve) => {
    new foundry.applications.api.DialogV2({
      window: { title: `🔫 ${title}` },
      content: `<div style="padding:8px;">
        <p style="text-align:center; margin-bottom:8px;"><strong>Choose your dueling weapon:</strong></p>
        <select id="showdown-weapon-select" style="width:100%; padding:6px; font-size:1em;">
          ${options}
        </select>
      </div>`,
      buttons: [
        { action: "select", label: "🔫 Draw!", default: true, callback: (event, button, dialogApp) => {
          const form = dialogApp?.element ?? button?.closest(".application") ?? document;
          const selectedId = form.querySelector("#showdown-weapon-select")?.value ?? document.querySelector("#showdown-weapon-select")?.value;
          resolve(selectedId ? actor.items.get(selectedId) : firearms[0]);
        }},
      ],
      modal: true, rejectClose: false,
      close: () => resolve(firearms[0]) // Default to first if closed
    }).render(true);
  });
}

/* ============================================================ */
/*  GM Panic Button                                              */
/* ============================================================ */

function _showPanicButton() {
  if (document.getElementById("showdown-panic-btn")) return;
  const btn = document.createElement("button");
  btn.id = "showdown-panic-btn";
  btn.type = "button";
  btn.className = "showdown-panic-btn";
  btn.textContent = "✖ End Showdown";
  btn.title = "Emergency: End the showdown and clean up everything";
  btn.addEventListener("click", () => emergencyEndShowdown());
  document.body.appendChild(btn);
}

function _removePanicButton() { document.getElementById("showdown-panic-btn")?.remove(); }

async function emergencyEndShowdown() {
  console.log("Showdown! | EMERGENCY END triggered");
  ShowdownSocket.emit("SHOWDOWN_END", {});
  _cleanupShowdown();
  for (const combat of game.combats) {
    if (combat.getFlag(MODULE_ID, "isShowdown")) {
      try { await combat.unsetFlag(MODULE_ID, "isShowdown"); } catch (e) { console.warn("Showdown! | Could not unset flag:", e); }
    }
  }
  ui.notifications.info("Showdown ended.");
}

/* ============================================================ */
/*  Init Hook                                                    */
/* ============================================================ */

Hooks.once("init", () => {
  console.log("Showdown! | Initializing Duel System");

  const mod = game.modules.get(MODULE_ID);
  mod.api = { ShowdownTracker, ShowdownHUD, ShowdownSocket, ShowdownAudio, ShowdownRolls, startShowdown, showShowdownSetup, emergencyEndShowdown, MODULE_ID };

  const s = (key, opts) => game.settings.register(MODULE_ID, key, opts);
  s("maxTensionRounds", { name: "Max Tension Rounds", hint: "Maximum staredown rounds before forced draw.", scope: "world", config: true, type: Number, default: 5, range: { min: 1, max: 10, step: 1 } });
  s("nerveDCBase", { name: "Nerve DC Base", hint: "Starting DC for nerve checks. Increases dynamically: +2 on pass, +4 on fail, +1 on comeback.", scope: "world", config: true, type: Number, default: 10 });
  s("nerveDCIncrement", { name: "Nerve DC Pass Increment", hint: "DC increase after passing a nerve check.", scope: "world", config: true, type: Number, default: 2 });
  s("nerveBonusPerRound", { name: "Nerve Bonus Per Round", hint: "Draw bonus gained per successful Hold. Comeback gives +1 extra.", scope: "world", config: true, type: Number, default: 2 });
  s("drawAdvantageThreshold", { name: "Draw Advantage Threshold", hint: "Gap for advantage/disadvantage on shot.", scope: "world", config: true, type: Number, default: 5 });
  s("autoCrit", { name: "Auto-Crit on Hit", hint: "All Showdown hits are crits.", scope: "world", config: true, type: Boolean, default: true });
  s("drawBonusTier1", { name: "Draw Bonus Tier 1", hint: "Draw total for +1d4 bonus damage.", scope: "world", config: true, type: Number, default: 20 });
  s("drawBonusTier2", { name: "Draw Bonus Tier 2", hint: "Draw total for +1d6 bonus damage.", scope: "world", config: true, type: Number, default: 23 });
  s("drawBonusTier3", { name: "Draw Bonus Tier 3", hint: "Draw total for +1d8 bonus damage.", scope: "world", config: true, type: Number, default: 27 });
  s("baseWeaponDamage", { name: "Base Weapon Damage", hint: "Default damage dice.", scope: "world", config: true, type: String, default: "1d10" });
  s("enableAudio", { name: "Enable Audio", hint: "Play sound effects.", scope: "client", config: true, type: Boolean, default: true });
  s("showdownPlaylist", { name: "Showdown Playlist", hint: "Name of the playlist to play during the showdown. Leave blank to disable.", scope: "world", config: true, type: String, default: "" });
  s("showdownSong", { name: "Showdown Song", hint: "Name of the specific song in the playlist. Leave blank to play the first track.", scope: "world", config: true, type: String, default: "" });
  s("enableCanvasZoom", { name: "Enable Canvas Zoom", hint: "Cinematic zoom during staredown.", scope: "client", config: true, type: Boolean, default: true });
  s("enableLetterbox", { name: "Enable Letterbox", hint: "Cinematic black bars.", scope: "client", config: true, type: Boolean, default: true });
  console.log("Showdown! | Settings registered");
});

/* ============================================================ */
/*  Ready Hook                                                   */
/* ============================================================ */

Hooks.once("ready", () => {
  try { ShowdownSocket.initialize(); } catch (e) { console.error("Showdown! | Socket error:", e); }
  console.log("Showdown! | Ready to duel 🤠");
  if (game.user.isGM) setTimeout(() => _injectShowdownButton(document), 1500);
});

/* ============================================================ */
/*  Button Injection + Hooks                                     */
/* ============================================================ */

Hooks.on("renderCombatTracker", (app, html) => { if (game.user.isGM) _injectShowdownButton(html instanceof HTMLElement ? html : html?.[0] ?? html); });
Hooks.on("renderSidebar", () => { if (game.user.isGM) setTimeout(() => _injectShowdownButton(document), 300); });
Hooks.on("createCombat", () => { if (game.user.isGM) setTimeout(() => _injectShowdownButton(document), 500); });
Hooks.on("deleteCombat", (combat) => {
  if (combat.getFlag(MODULE_ID, "isShowdown")) _cleanupShowdown();
  if (game.user.isGM) setTimeout(() => _injectShowdownButton(document), 500);
});
Hooks.on("updateCombat", (combat) => {
  if (combat.getFlag(MODULE_ID, "isShowdown")) _refreshUI();
});

function _injectShowdownButton(root) {
  if (!root) return;
  const el = (root instanceof HTMLElement || root === document) ? root : root[0] ?? root;
  if (!el?.querySelector) return;
  if (document.querySelector(".showdown-trigger-btn")) return;
  for (const sel of ["#combat footer.directory-footer", "#combat .encounter-controls", "#combat header.combat-tracker-header", "#combat .combat-tracker", "#combat"]) {
    const t = el.querySelector(sel) ?? document.querySelector(sel);
    if (t && !t.querySelector(".showdown-trigger-btn")) {
      const w = document.createElement("div");
      w.className = "showdown-trigger-wrapper";
      w.innerHTML = `<button type="button" class="showdown-trigger-btn" title="Start a Showdown Duel">🤠 Showdown!</button>`;
      w.querySelector("button").addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); showShowdownSetup(); });
      t.prepend(w);
      console.log(`Showdown! | Button injected via: ${sel}`);
      return;
    }
  }
}

/* ============================================================ */
/*  Setup Dialog                                                 */
/* ============================================================ */

async function showShowdownSetup() {
  if (!game.user.isGM) { ui.notifications.warn("Only the GM can start a Showdown."); return; }
  const tokens = canvas.tokens?.placeables ?? [];
  if (tokens.length < 2) { ui.notifications.warn("Need at least 2 tokens on the scene."); return; }
  const pcs = tokens.filter(t => t.actor?.hasPlayerOwner), npcs = tokens.filter(t => !t.actor?.hasPlayerOwner);
  const allOpts = tokens.map(t => `<option value="${t.id}">${t.name} ${t.actor?.hasPlayerOwner ? "(PC)" : "(NPC)"}</option>`).join("");
  const pcOpts = pcs.length ? pcs.map(t => `<option value="${t.id}">${t.name}</option>`).join("") : allOpts;
  const npcOpts = npcs.length ? npcs.map(t => `<option value="${t.id}">${t.name}</option>`).join("") : allOpts;
  const content = `<div style="padding:8px"><p style="text-align:center;margin-bottom:12px"><strong>Choose your duelists</strong></p><div style="display:flex;gap:16px;margin-bottom:10px"><div style="flex:1"><label style="font-weight:bold;display:block;margin-bottom:4px">🤠 Duelist 1 (PC)</label><select id="showdown-pc-select" style="width:100%">${pcOpts}</select></div><div style="flex:1"><label style="font-weight:bold;display:block;margin-bottom:4px">🎯 Duelist 2 (NPC)</label><select id="showdown-npc-select" style="width:100%">${npcOpts}</select></div></div></div>`;
  new foundry.applications.api.DialogV2({
    window: { title: "🤠 Showdown! — Choose Duelists" }, content,
    buttons: [
      { action: "showdown", label: "🤠 DRAW!", default: true, callback: async (event, button, dialogApp) => {
        const form = dialogApp?.element ?? button?.closest(".application") ?? document;
        const pcId = form.querySelector("#showdown-pc-select")?.value ?? document.querySelector("#showdown-pc-select")?.value;
        const npcId = form.querySelector("#showdown-npc-select")?.value ?? document.querySelector("#showdown-npc-select")?.value;
        if (!pcId || !npcId) { ui.notifications.error("Select both duelists."); return; }
        if (pcId === npcId) { ui.notifications.error("Can't duel yourself, partner."); return; }
        await _initFromTokens(pcId, npcId);
      }},
      { action: "cancel", label: "Cancel" }
    ],
    modal: false, rejectClose: false
  }).render(true);
}

async function _initFromTokens(pcTokenId, npcTokenId) {
  const pcToken = canvas.tokens.get(pcTokenId), npcToken = canvas.tokens.get(npcTokenId);
  if (!pcToken || !npcToken) { ui.notifications.error("Could not find tokens."); return; }
  console.log(`Showdown! | Creating encounter: ${pcToken.name} vs ${npcToken.name}`);
  const combat = await Combat.implementation.create({});
  await combat.createEmbeddedDocuments("Combatant", [
    { tokenId: pcToken.id, sceneId: canvas.scene.id, actorId: pcToken.actor?.id },
    { tokenId: npcToken.id, sceneId: canvas.scene.id, actorId: npcToken.actor?.id }
  ]);
  await new Promise(r => setTimeout(r, 400));
  await startShowdown(combat);
}

/* ============================================================ */
/*  Start Showdown                                               */
/* ============================================================ */

async function startShowdown(combat) {
  const combatants = combat.combatants;
  let pc = combatants.find(c => c.actor?.hasPlayerOwner), npc = combatants.find(c => !c.actor?.hasPlayerOwner);
  if (!pc || !npc) { const arr = combatants.contents; if (arr.length >= 2) { pc = arr[0]; npc = arr[1]; } else { ui.notifications.error("Need 2 combatants."); return; } }
  console.log(`Showdown! | Starting: ${pc.name} vs ${npc.name}`);
  await combat.setFlag(MODULE_ID, "isShowdown", true);
  await combat.setFlag(MODULE_ID, "phase", "staredown");
  await combat.setFlag(MODULE_ID, "tensionRound", 0);
  await combat.setFlag(MODULE_ID, "pcDecision", null);
  await combat.setFlag(MODULE_ID, "npcDecision", null);
  await combat.setFlag(MODULE_ID, "pcCombatantId", pc.id);
  await combat.setFlag(MODULE_ID, "npcCombatantId", npc.id);
  await combat.setFlag(MODULE_ID, "drawPhase", "ready");
  await combat.setFlag(MODULE_ID, "shotPhase", "winner");
  await combat.setFlag(MODULE_ID, "exchangeCount", 1);
  await combat.setFlag(MODULE_ID, "winnerHitThisExchange", false);
  const nd = { bonus: 0, isShaken: false, dc: null, steeled: false, drawResult: null, drawNat20: false };
  await pc.setFlag(MODULE_ID, "nerve", foundry.utils.deepClone(nd));
  await npc.setFlag(MODULE_ID, "nerve", foundry.utils.deepClone(nd));
  await combat.activate();
  await combat.update({ round: 1, turn: 0 });
  await ChatMessage.implementation.create({ content: `<div class="showdown-chat showdown-chat-announce">🤠 A Showdown begins between <strong>${pc.name}</strong> and <strong>${npc.name}</strong>!</div>`, speaker: { alias: "Showdown!" } });

  ShowdownSocket.emit("SHOWDOWN_START", { combatId: combat.id });
  ShowdownSocket.emit("SHOW_LETTERBOX", {});
  const pcT = pc.token?.object, npcT = npc.token?.object;
  if (pcT && npcT) ShowdownSocket.emit("ZOOM_TO", { x: (pcT.center.x + npcT.center.x) / 2, y: (pcT.center.y + npcT.center.y) / 2, scale: 1.5, duration: 2000 });
  ShowdownAudio.playForAll("whistle");
  if (game.user.isGM) _showPanicButton();
}
