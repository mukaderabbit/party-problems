import { GENDERS, HIRE_COST, PARAMETERS, PARAMETER_BY_ID } from "./constants.js";
import { cardCategoryPresentation } from "./card-category-style.js";
import { chainFutureDetails } from "./chain-presenter.js";
import {
  presentChanges,
  presentSwipePreviewChanges,
  requirementDisplayClass,
  summarizePartyWideChanges
} from "./change-presenter.js";
import { loadMasterData } from "./data-loader.js";
import { createNextRunState, createRetryRunState, createRunState, nextStageDefinition } from "./domain.js";
import { evaluationForCard } from "./encounter-instance.js";
import { applyTargetNameTemplate } from "./encounter-targeting.js";
import { effectiveParameter, maxHp } from "./effective-parameter-calculator.js";
import { CharacterGenerator } from "./character-generator.js";
import { partyEvaluation } from "./encounter-resolver.js";
import { PreviewResolver } from "./preview-resolver.js";
import { PartyResolver } from "./party-resolver.js";
import { createRandom } from "./random.js";
import { RunProgression } from "./run-progression.js";
import { clearAutosave, loadAutosave, saveAutosave } from "./save-game.js";

const app = document.querySelector("#app");
const html = (strings, ...values) => strings.reduce((output, part, index) => output + part + (values[index] ?? ""), "");
const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

function requestedSeedFromUrl() {
  return new URL(location.href).searchParams.get("seed");
}

function createSeed() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function traitName(trait, masters) {
  const definition = masters.traitsById[trait.id];
  if (trait.id === "training") {
    return `修行中（${PARAMETER_BY_ID[trait.state.parameter].name} ${trait.state.threshold}）`;
  }
  if (trait.id === "temporary_companion") return `道連れ（あと${trait.state.remainingEncounters}遭遇）`;
  if (definition.tags?.includes("goldfish")) return `金魚の糞（${trait.state.followTargetCharacterName}）`;
  return definition.name;
}

function phaseLabel(state, stage) {
  if (state.phase === "recruitment") return `募集 ${Math.min(state.initialCandidatesSeen + 1, stage.initialCandidateCount)}/${stage.initialCandidateCount}`;
  if (state.encountersResolved >= stage.encounterCount) return "FINAL BOSS";
  return `遭遇 ${state.encountersResolved + 1}/${stage.encounterCount}`;
}

function portraitPath(character, masters) {
  const portrait = masters.portraitsById[character.portraitId];
  return portrait ? `./${portrait.path}` : null;
}

function encounterImage(encounter, masters) {
  return masters.encounterImagesByEncounterId[encounter.id] ?? null;
}

function cardCategoryHeaderMarkup(category) {
  return html`
    <div class="card-meta-row">
      <div class="card-category-label" aria-label="カード種別：${escapeHtml(category.categoryText)}">
        <span class="card-category-icon" aria-hidden="true">${escapeHtml(category.displayIcon)}</span>
        <span>${escapeHtml(category.categoryText)}</span>
      </div>
      <span class="card-category-rule" aria-hidden="true"></span>
      ${category.sourceLabel ? html`<span class="card-source-label">${escapeHtml(category.sourceLabel)}</span>` : ""}
    </div>`;
}

function cardFrameMarkup(category) {
  return category.frameSprite
    ? html`<img class="card-frame-layer" src="./${escapeHtml(category.frameSprite)}" alt="" aria-hidden="true">`
    : '<span class="card-frame-layer" aria-hidden="true"></span>';
}

function partyMarkup(state, masters, stage) {
  const members = state.party.map((character) => {
    const maximum = maxHp(character, masters);
    const hpRate = Math.max(0, Math.min(100, maximum ? character.currentHp / maximum * 100 : 0));
    const portrait = portraitPath(character, masters);
    return html`
      <article class="party-member" data-character-id="${escapeHtml(character.id)}" tabindex="0" title="フォーカスで特性を表示">
        ${portrait ? html`<img class="party-portrait" src="${escapeHtml(portrait)}" alt="" loading="lazy">` : ""}
        <h3>${escapeHtml(character.name)}</h3>
        <div class="identity">${character.gender === "male" ? "♂" : "♀"} ${escapeHtml(masters.speciesById[character.speciesId].name)}</div>
        <div class="job">${escapeHtml(masters.jobsById[character.jobId].name)}</div>
        <div class="hp-line">HP ${character.currentHp}/${maximum}</div>
        <div class="hp-track"><div class="hp-fill" style="width:${hpRate}%"></div></div>
        <div class="mini-params">${PARAMETERS.map((parameter) => html`<span title="${parameter.name}">${parameter.icon}${effectiveParameter(character, parameter.id, masters)}</span>`).join("")}</div>
      </article>`;
  });
  while (members.length < stage.partyLimit) members.push('<div class="empty-slot" aria-label="空き枠">＋</div>');
  return members.join("");
}

function characterCardMarkup(card, masters, category) {
  const character = card.character;
  const portrait = portraitPath(character, masters);
  const traits = character.traits.length
    ? character.traits.map((trait) => {
      const definition = masters.traitsById[trait.id];
      return html`<div class="trait"><strong>${escapeHtml(traitName(trait, masters))}</strong><br>${escapeHtml(definition.description)}</div>`;
    }).join("")
    : '<div class="trait">特性なし</div>';
  return html`
    ${cardCategoryHeaderMarkup(category)}
    ${card.scheduledDefinition ? html`<h2>${escapeHtml(card.scheduledDefinition.name)}</h2><div class="chain-candidate-name">${escapeHtml(character.name)}</div>` : html`<h2>${escapeHtml(character.name)}</h2>`}
    <div class="profile-meta">
      <span class="pill">${GENDERS[character.gender]}</span>
      <span class="pill">${escapeHtml(masters.speciesById[character.speciesId].name)}</span>
      <span class="pill">${escapeHtml(masters.jobsById[character.jobId].name)}</span>
      <span class="pill hire-cost">雇用 ${HIRE_COST}G</span>
      <span class="pill">HP ${character.currentHp}/${maxHp(character, masters)}</span>
    </div>
    ${portrait ? html`<div class="profile-portrait"><img src="${escapeHtml(portrait)}" alt="${escapeHtml(character.name)}の立ち絵"></div>` : ""}
    <div class="parameter-grid">
      ${PARAMETERS.map((parameter) => html`
        <div class="parameter p-${parameter.id}">
          <span class="icon">${parameter.icon}</span>
          <span>${parameter.name}<br><small>基礎 ${character.base[parameter.id]}</small></span>
          <strong>${effectiveParameter(character, parameter.id, masters)}</strong>
        </div>`).join("")}
    </div>
    <div class="trait-list">${traits}</div>`;
}

function chainDetailMarkup(card, masters) {
  const details = chainFutureDetails(card, masters);
  if (!details) return "";
  return html`
    <details class="chain-detail">
      <summary>後日イベントあり</summary>
      <div class="chain-detail-body">
        <strong>後日：${escapeHtml(details.title)}</strong>
        <span>${escapeHtml(details.timingLabel)}</span>
        ${details.lines.map((line) => html`<span>${escapeHtml(line)}</span>`).join("")}
      </div>
    </details>`;
}

function aggregationName(evaluation) {
  return {
    max: "最大値",
    sum: "合計値",
    min: "最小値",
    count_at_least: `${evaluation.threshold}以上の人数`,
    each: "各メンバー"
  }[evaluation.aggregation];
}

function encounterCardMarkup(card, state, masters, category) {
  const encounter = card.definition;
  const image = encounterImage(encounter, masters);
  const instanceEvaluation = evaluationForCard(card);
  const evaluated = partyEvaluation(state.party, instanceEvaluation, masters);
  const requirementClass = requirementDisplayClass(evaluated.value, instanceEvaluation.target);
  const displayName = applyTargetNameTemplate(encounter.titleTemplate ?? encounter.name, card);
  const displayDescription = applyTargetNameTemplate(encounter.descriptionTemplate ?? encounter.description, card);
  const bonuses = (encounter.bonusRewards ?? []).map((bonus) => html`<div class="trait">追加候補：${escapeHtml(bonus.label)}</div>`).join("");
  return html`
    ${cardCategoryHeaderMarkup(category)}
    <h2>${escapeHtml(displayName)}</h2>
    ${card.resolvedVariantId === "party_full_hp" ? '<div class="target-lock">全員HP満タン・別内容</div>' : ""}
    ${card.protectorCharacterId ? html`<div class="target-lock">PROTECTOR <strong>${escapeHtml(card.protectorCharacterName)}</strong> → PROTECTED <strong>${escapeHtml(card.protectedCharacterName)}</strong>・解除候補 ${escapeHtml(card.removeTraitName)}</div>` : ""}
    ${card.targetCharacterId && !card.protectorCharacterId ? html`<div class="target-lock">TARGET <strong>${escapeHtml(card.targetCharacterName)}</strong>${card.targetParameter ? `・${PARAMETER_BY_ID[card.targetParameter].icon}${PARAMETER_BY_ID[card.targetParameter].name}` : ""}</div>` : ""}
    ${card.targetTraitId ? html`<div class="target-lock">COUNSELING <strong>${escapeHtml(card.targetTraitName)}</strong></div>` : ""}
    ${image ? html`<div class="encounter-art ${image.sourceType}"><img src="./${escapeHtml(image.path)}" alt="${escapeHtml(displayName)}" loading="eager"></div>` : (encounter.minStage ?? 1) >= 5 ? '<div class="encounter-art placeholder" aria-label="仮画像">STAGE 5<br>PLACEHOLDER</div>' : ""}
    ${displayDescription ? html`<p class="card-description">${escapeHtml(displayDescription)}</p>` : '<p class="card-description">行く手を阻む強敵。戦うか、退くか。</p>'}
    ${chainDetailMarkup(card, masters)}
    <div class="evaluation">
      <span class="evaluation-label">${PARAMETER_BY_ID[instanceEvaluation.parameter].icon} ${PARAMETER_BY_ID[instanceEvaluation.parameter].name}・${aggregationName(instanceEvaluation)}</span>
      <span class="evaluation-values"><span>要求 <strong class="requirement-value ${requirementClass}" data-current-value="${evaluated.value}" data-required-target="${instanceEvaluation.target}">${instanceEvaluation.target}</strong></span><span>現在 <strong>${evaluated.value}</strong></span></span>
      ${evaluated.magicAssist > 0 ? html`<span class="ability-note">${instanceEvaluation.aggregation === "count_at_least"
        ? `魔術師補助：各自の${PARAMETER_BY_ID[instanceEvaluation.parameter].name} +${evaluated.magicAssist}（補助前 ${evaluated.baseValue}人）`
        : `魔術師補助 +${evaluated.magicAssist}（基礎評価 ${evaluated.baseValue}）`}</span>` : ""}
      ${card.targetRolls?.length > 1 ? html`<span class="ability-note">吟遊詩人補助：D3［${card.targetRolls.join("・")}］→ ${card.resolvedD3}</span>` : ""}
    </div>
    ${bonuses ? html`<div class="trait-list">${bonuses}</div>` : ""}`;
}

function choiceLabels(card) {
  if (card.kind === "recruit") return card.scheduledDefinition
    ? { no: card.scheduledDefinition.reject.label, yes: card.scheduledDefinition.accept.label }
    : { no: "見送る", yes: "雇う" };
  return { no: card.definition.reject.label, yes: card.definition.accept.label };
}

function changeClass(change) {
  if (change.type === "section") return "section";
  if (["death", "leave", "dismiss", "sacrifice", "retreat_damage", "boss_shortfall_damage", "trait_added", "run_failed", "blocked"].includes(change.type)) return "bad";
  if (["join", "bonus", "healing", "trait_removed", "scheduled", "stage_clear", "game_clear", "phase", "run_restart"].includes(change.type)) return "good";
  if (["gold", "hp", "parameter"].includes(change.type)) return change.amount >= 0 ? "good" : "bad";
  return "info";
}

class GameApp {
  constructor(masters) {
    this.masters = masters;
    this.storage = browserStorage();
    this.drag = null;
    this.previewResult = null;
    this.busy = false;
    this.resultTimer = null;
    const requestedSeed = requestedSeedFromUrl();
    const saved = loadAutosave(this.storage, this.masters, requestedSeed);
    if (saved) {
      this.restoreRuntime(saved);
      this.pendingResultChanges = [{ type: "phase", text: "自動セーブから再開" }];
    } else {
      this.createFreshRuntime(requestedSeed || createSeed());
      this.pendingResultChanges = [];
    }
    this.saveProgress();
    this.render();
  }

  createFreshRuntime(seed) {
    this.seed = seed;
    this.random = createRandom(this.seed);
    this.generator = new CharacterGenerator(this.masters, this.random);
    this.progression = new RunProgression(this.masters, this.random, this.generator);
    this.stage = this.masters.stagesByNumber[1];
    this.state = createRunState(this.stage, this.seed);
    this.card = this.progression.nextCard(this.state);
  }

  restoreRuntime(saved) {
    this.seed = saved.seed;
    this.state = saved.state;
    this.stage = this.masters.stagesById[this.state.stageId];
    this.random = createRandom(this.seed, saved.randomState);
    this.generator = new CharacterGenerator(this.masters, this.random);
    this.generator.restoreState(saved.generatorState);
    this.generator.reserveExistingCharacterIds(this.state.party);
    this.progression = new RunProgression(this.masters, this.random, this.generator);
    this.progression.restoreState(saved.progressionState);
    this.card = saved.card;
  }

  saveProgress() {
    return saveAutosave(this.storage, {
      seed: this.seed,
      state: this.state,
      card: this.card,
      randomState: this.random.getState(),
      generatorState: this.generator.getState(),
      progressionState: this.progression.getState()
    });
  }

  render() {
    this.clearResultTimer();
    if (!this.card || ["won", "failed"].includes(this.state.phase)) {
      this.renderEnd();
      return;
    }
    const resultChanges = this.pendingResultChanges;
    this.pendingResultChanges = [];
    const labels = choiceLabels(this.card);
    const cardCategory = cardCategoryPresentation(this.card);
    const cardCategoryStyle = [
      `--card-category-color:${cardCategory.borderColor}`,
      `--card-category-border-width:${cardCategory.borderWidth}`,
      `--card-category-border-style:${cardCategory.borderStyle}`,
      `--card-category-radius:${cardCategory.borderRadius}`
    ].join(";");
    const remaining = Math.max(0, this.stage.encounterCount - this.state.encountersResolved);
    app.innerHTML = html`
      <header class="topbar" aria-label="ラン情報">
        <div class="run-summary">
          <span>STAGE ${this.state.currentStage} / RUN ${this.state.runNumber ?? 1}</span>
          <strong>${this.state.gold}G</strong>
          <span>${this.state.phase === "recruitment" ? phaseLabel(this.state, this.stage) : `残り ${remaining}`}</span>
        </div>
      </header>
      <section class="party-panel" aria-label="現在のパーティ">
        <div class="section-title"><span>PARTY</span><span>${this.state.party.length}/${this.stage.partyLimit}・フォーカスで特性表示</span></div>
        <div class="party-row">${partyMarkup(this.state, this.masters, this.stage)}</div>
        <div class="party-focus-detail" hidden></div>
      </section>
      <section class="swipe-stage">
        <div class="choice-label no" data-choice="no">← ${escapeHtml(labels.no)}</div>
        <div class="choice-label yes" data-choice="yes">${escapeHtml(labels.yes)} →</div>
        <div class="card-wrap">
          <article class="swipe-card ${cardCategory.classNames.join(" ")}" style="${escapeHtml(cardCategoryStyle)}" data-card-category="${escapeHtml(cardCategory.categoryId)}"${cardCategory.eventSubtypeId ? ` data-event-subtype="${escapeHtml(cardCategory.eventSubtypeId)}"` : ""} tabindex="0" aria-label="${escapeHtml(cardCategory.categoryText)}カード。左右へドラッグして選択">
            ${cardFrameMarkup(cardCategory)}
            ${this.card.kind === "recruit" ? characterCardMarkup(this.card, this.masters, cardCategory) : encounterCardMarkup(this.card, this.state, this.masters, cardCategory)}
          </article>
        </div>
        <div class="preview" role="status"><div class="preview-title"></div><div class="preview-lines"></div></div>
        <div class="result-popup${resultChanges.length ? " is-visible" : ""}" role="status" aria-live="polite">
          <div class="result-popup-title">RESULT</div>
          <div class="result-popup-lines">${resultChanges.map((change) => html`<span class="preview-line ${changeClass(change)}">${escapeHtml(change.text)}</span>`).join("")}</div>
        </div>
        <div class="hint">← ドラッグして結果確認・振り切って確定 →</div>
      </section>
      <dialog class="departure-dialog" aria-labelledby="departure-title"></dialog>`;
    this.bindPartyPanel();
    this.bindSwipe();
    if (resultChanges.length) this.scheduleResultPopup();
  }

  scheduleResultPopup() {
    this.resultTimer = setTimeout(() => {
      this.resultTimer = null;
      app.querySelector(".result-popup")?.classList.remove("is-visible");
    }, 2600);
  }

  clearResultTimer() {
    if (!this.resultTimer) return;
    clearTimeout(this.resultTimer);
    this.resultTimer = null;
  }

  queueResultPopup(changes, party = this.state.party, card = null) {
    this.pendingResultChanges = presentChanges(
      changes.filter((change) => change.text),
      party,
      card
    );
  }

  bindPartyPanel() {
    for (const memberElement of app.querySelectorAll(".party-member")) {
      const show = () => this.showPartyDetail(memberElement.dataset.characterId);
      memberElement.addEventListener("focus", show);
      memberElement.addEventListener("click", () => {
        memberElement.focus();
        show();
      });
      memberElement.addEventListener("blur", () => setTimeout(() => this.hidePartyDetailIfUnfocused(), 0));
    }
    const detail = app.querySelector(".party-focus-detail");
    detail?.addEventListener("focusout", () => setTimeout(() => this.hidePartyDetailIfUnfocused(), 0));
  }

  hidePartyDetailIfUnfocused() {
    const detail = app.querySelector(".party-focus-detail");
    if (!detail) return;
    const memberFocused = [...app.querySelectorAll(".party-member")].some((member) => member === document.activeElement);
    const detailFocused = detail.contains(document.activeElement);
    if (memberFocused || detailFocused) return;
    detail.hidden = true;
    detail.innerHTML = "";
  }

  showPartyDetail(characterId) {
    const character = this.state.party.find((member) => member.id === characterId);
    const detail = app.querySelector(".party-focus-detail");
    if (!character || !detail) return;
    const traits = character.traits.length
      ? character.traits.map((trait) => {
        const definition = this.masters.traitsById[trait.id];
        return html`<span class="focused-trait"><strong>${escapeHtml(traitName(trait, this.masters))}</strong> — ${escapeHtml(definition.description)}</span>`;
      }).join("")
      : '<span class="focused-trait">特性なし</span>';
    const jobAbility = this.masters.jobsById[character.jobId].ability;
    detail.hidden = false;
    detail.innerHTML = html`
      <div class="party-detail-head">
        <div><strong>${escapeHtml(character.name)}</strong><span>${GENDERS[character.gender]}・${escapeHtml(this.masters.speciesById[character.speciesId].name)}・${escapeHtml(this.masters.jobsById[character.jobId].name)}</span></div>
        <button class="dismiss-button" type="button">脱退させる</button>
      </div>
      <div class="job-ability"><strong>職業能力：${escapeHtml(jobAbility.name)}</strong><span>${escapeHtml(jobAbility.description)}</span></div>
      <div class="focused-traits">${traits}</div>`;
    detail.querySelector(".dismiss-button").addEventListener("click", () => this.openDepartureDialog(characterId));
  }

  openDepartureDialog(characterId) {
    if (this.busy) return;
    const character = this.state.party.find((member) => member.id === characterId);
    const dialog = app.querySelector(".departure-dialog");
    if (!character || !dialog) return;
    const result = PartyResolver.previewDeparture(this.state, characterId, this.masters);
    dialog.innerHTML = html`
      <form method="dialog">
        <p class="eyebrow">VOLUNTARY DEPARTURE</p>
        <h2 id="departure-title">${escapeHtml(character.name)}を脱退させますか？</h2>
        <p class="dialog-description">この操作では遭遇数は進みません。特性による連鎖は同時に確定します。</p>
        <div class="departure-preview">
          ${summarizePartyWideChanges(result.changes, this.state.party).map((change) => html`<span class="preview-line ${changeClass(change)}">${escapeHtml(change.text)}</span>`).join("")}
        </div>
        <div class="dialog-actions">
          <button class="dialog-cancel" value="cancel" type="submit">やめる</button>
          <button class="dialog-confirm" value="confirm" type="button">脱退を確定</button>
        </div>
      </form>`;
    dialog.querySelector(".dialog-confirm").addEventListener("click", () => {
      dialog.close();
      this.queueResultPopup(result.changes, this.state.party);
      this.state = result.state;
      const previousCard = this.card;
      this.card = this.progression.replaceInvalidTarget(this.card, this.state);
      if (previousCard !== this.card) {
        this.pendingResultChanges.push({ type: "phase", text: "対象不在のためEncounterを再生成" });
      }
      this.previewResult = null;
      this.saveProgress();
      this.render();
    });
    dialog.showModal();
  }

  bindSwipe() {
    const cardElement = app.querySelector(".swipe-card");
    cardElement.addEventListener("pointerdown", (event) => {
      if (this.busy) return;
      this.clearResultTimer();
      app.querySelector(".result-popup")?.classList.remove("is-visible");
      cardElement.focus({ preventScroll: true });
      this.drag = { pointerId: event.pointerId, startX: event.clientX, x: 0 };
      cardElement.setPointerCapture(event.pointerId);
    });
    cardElement.addEventListener("pointermove", (event) => {
      if (!this.drag || event.pointerId !== this.drag.pointerId || this.busy) return;
      this.drag.x = event.clientX - this.drag.startX;
      this.updateDrag(cardElement);
    });
    const finish = (event) => {
      if (!this.drag || event.pointerId !== this.drag.pointerId || this.busy) return;
      const x = this.drag.x;
      this.drag = null;
      if (Math.abs(x) >= this.threshold()) this.commit(x > 0 ? "yes" : "no", cardElement);
      else this.resetCard(cardElement);
    };
    cardElement.addEventListener("pointerup", finish);
    cardElement.addEventListener("pointercancel", finish);
    cardElement.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const decision = event.key === "ArrowRight" ? "yes" : "no";
        this.showPreview(decision, 1);
        this.commit(decision, cardElement);
      }
    });
  }

  threshold() {
    return Math.min(130, Math.max(78, innerWidth * 0.22));
  }

  updateDrag(cardElement) {
    const x = this.drag.x;
    const progress = Math.min(1, Math.abs(x) / this.threshold());
    cardElement.style.transform = `translateX(${x}px) rotate(${x / 18}deg)`;
    cardElement.style.boxShadow = `0 20px 52px rgba(${x > 0 ? "85,216,144" : "255,109,117"},${0.15 + progress * 0.22})`;
    app.querySelector(`.choice-label.${x >= 0 ? "yes" : "no"}`).style.opacity = String(0.45 + progress * 0.55);
    if (Math.abs(x) > 8) this.showPreview(x > 0 ? "yes" : "no", progress);
    else this.hidePreview();
  }

  showPreview(decision, progress) {
    this.clearResultTimer();
    app.querySelector(".result-popup")?.classList.remove("is-visible");
    if (!this.previewResult || this.previewResult.decision !== decision) {
      this.previewResult = {
        decision,
        result: PreviewResolver.preview(this.state, this.card, decision, this.masters)
      };
    }
    const preview = app.querySelector(".preview");
    const labels = choiceLabels(this.card);
    preview.className = `preview visible ${decision}`;
    preview.style.opacity = String(Math.max(.35, progress));
    preview.querySelector(".preview-title").textContent = `${labels[decision]}した場合`;
    const meaningful = this.previewResult.result.changes.filter((change) => change.type !== "timer" || change.amount <= 1);
    this.updateRequirementPreview(decision, this.previewResult.result.changes);
    const displayed = presentSwipePreviewChanges(meaningful, this.state.party, this.card);
    preview.querySelector(".preview-lines").innerHTML = displayed.length
      ? displayed.map((change) => html`<span class="preview-line ${changeClass(change)}">${escapeHtml(change.text)}</span>`).join("")
      : '<span class="preview-line info">変化なし</span>';
  }

  hidePreview() {
    const preview = app.querySelector(".preview");
    if (preview) preview.className = "preview";
    this.updateRequirementPreview();
    this.previewResult = null;
  }

  updateRequirementPreview(decision = null, changes = []) {
    const value = app.querySelector(".requirement-value");
    if (!value) return;
    value.classList.remove("requirement-met", "requirement-unmet", "requirement-lethal");
    value.classList.add(requirementDisplayClass(
      Number(value.dataset.currentValue),
      Number(value.dataset.requiredTarget),
      decision,
      changes
    ));
  }

  resetCard(cardElement) {
    cardElement.style.transition = "transform .2s ease, box-shadow .2s ease";
    cardElement.style.transform = "";
    cardElement.style.boxShadow = "";
    for (const label of app.querySelectorAll(".choice-label")) label.style.opacity = "";
    this.hidePreview();
    setTimeout(() => { if (cardElement.isConnected) cardElement.style.transition = ""; }, 210);
  }

  commit(decision, cardElement) {
    if (this.busy) return;
    this.busy = true;
    const result = this.previewResult?.decision === decision
      ? this.previewResult.result
      : PreviewResolver.commit(this.state, this.card, decision, this.masters);
    const direction = decision === "yes" ? 1 : -1;
    cardElement.style.transition = "transform .18s ease-in, opacity .18s";
    cardElement.style.transform = `translateX(${direction * Math.max(innerWidth, 600)}px) rotate(${direction * 22}deg)`;
    cardElement.style.opacity = "0";
    setTimeout(() => {
      this.queueResultPopup(result.changes, this.state.party, this.card);
      this.state = result.state;
      this.previewResult = null;
      this.card = this.progression.nextCard(this.state);
      this.busy = false;
      this.saveProgress();
      this.render();
    }, 185);
  }

  renderEnd() {
    this.clearResultTimer();
    const won = this.state.phase === "won";
    const gameCleared = won && this.state.outcome === "game_clear";
    const nextStage = won ? nextStageDefinition(this.state, this.masters) : null;
    const boss = this.masters.bossesById[this.stage.bossId];
    const survivors = this.state.party.map((member) => `${member.name} HP ${member.currentHp}/${maxHp(member, this.masters)}`).join("、");
    app.innerHTML = html`
      <section class="end-card">
        <p class="eyebrow">${gameCleared ? "GAME CLEAR" : won ? "STAGE CLEAR" : "RUN FAILED"}</p>
        <h1>${won ? `${escapeHtml(this.stage.name)} 踏破` : "冒険は終わった"}</h1>
        <p>${won ? `${escapeHtml(boss.name)}を倒し、Stage ${this.state.currentStage}を生き延びました。` : `Stage ${this.state.currentStage}でパーティメンバーがいなくなりました。`}<br>最終所持金 ${this.state.gold}G ／ 生存 ${this.state.party.length}人${won && survivors ? `<br>${escapeHtml(survivors)}` : ""}</p>
        <button class="primary-button" type="button">${nextStage ? `生存メンバーでStage ${nextStage.stageNumber}へ` : gameCleared ? "新しい冒険を始める" : "Stage 1からやり直す"}</button>
        <div class="seed">seed: ${escapeHtml(this.seed)}</div>
      </section>`;
    app.querySelector("button").addEventListener("click", () => {
      if (nextStage) {
        this.startNextRun();
      } else if (gameCleared) {
        clearAutosave(this.storage);
        const url = new URL(location.href);
        url.searchParams.delete("seed");
        location.href = url;
      } else {
        this.restartFromStageOne();
      }
    });
  }

  startNextRun() {
    const nextSeed = createSeed();
    this.state = createNextRunState(this.state, this.masters, nextSeed);
    this.stage = this.masters.stagesById[this.state.stageId];
    this.startRuntime(nextSeed, `Stage ${this.state.currentStage}開始`);
  }

  restartFromStageOne() {
    const nextSeed = createSeed();
    this.state = createRetryRunState(this.state, this.masters, nextSeed);
    this.stage = this.masters.stagesById[this.state.stageId];
    this.startRuntime(nextSeed, "Stage 1から再出発");
  }

  startRuntime(nextSeed, message) {
    this.seed = nextSeed;
    this.random = createRandom(this.seed);
    this.generator = new CharacterGenerator(this.masters, this.random);
    this.generator.reserveExistingCharacterIds(this.state.party);
    this.progression = new RunProgression(this.masters, this.random, this.generator);
    this.card = this.progression.nextCard(this.state);
    this.drag = null;
    this.previewResult = null;
    this.busy = false;
    this.pendingResultChanges = [{ type: "phase", text: message }];
    this.saveProgress();
    this.render();
  }
}

loadMasterData()
  .then((masters) => new GameApp(masters))
  .catch((error) => {
    console.error(error);
    app.innerHTML = html`<section class="loading-card"><h1>起動できませんでした</h1><p class="error">${escapeHtml(error.stack ?? error.message)}</p></section>`;
  });
