import './onboarding.css';
import { check, radioGroup } from './appearance';
import { tileMedia } from './cards';
import { coverRatio, coverSeedOf, displayTitle } from './shelf';
import { appearance, applyAppearance, glows, isGlow, palettes, saveAppearance, scheme, schemeOf, type Appearance, type AppearanceMode, type Palette } from './theme';
import type { Library } from './catalog-types';
import {
  ONBOARDING_STEPS,
  browserAgentStatus,
  readAgentPreferences,
  readIntakeEnabled,
  summarizeLibrary,
  writeAgentPreferences,
  writeIntakeEnabled,
  type AgentArrival,
  type AgentPlace,
  type AgentSetupStatus,
  type OnboardingStep,
} from './onboarding-state';

const paletteNames: Record<Palette, string> = {
  brief: 'Brief', lilac: 'Lilac', birch: 'Birch', graphite: 'Graphite', arctic: 'Arctic', blossom: 'Blossom', peony: 'Peony',
  aurora: 'Aurora', dusk: 'Dusk', nebula: 'Nebula', solar: 'Solar', ember: 'Ember', orchid: 'Orchid',
  glacier: 'Glacier', peach: 'Peach', lagoon: 'Lagoon', moss: 'Moss',
};

const agentDots: Record<string, string> = {
  'claude-code': '#c85d38',
  'codex-omp': '#006d52',
  't3-code': '#2b6cb0',
  cursor: '#6d4ec4',
};

const folderPlusIcon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>';
const mac = () => navigator.userAgent.includes('Mac');

export type OnboardingHost = {
  desktop: boolean;
  getLibrary: () => Library;
  indexFolder: () => Promise<Library>;
  addFiles: () => void;
  getControl: () => { enabled: boolean; running: boolean };
  setControl: (enabled: boolean) => Promise<{ enabled: boolean; running: boolean } | null>;
  getAgentSetup: () => Promise<AgentSetupStatus>;
  installCli: () => Promise<AgentSetupStatus>;
  installSkill: (agentId: string) => Promise<AgentSetupStatus>;
  getWindow: () => { width: number; height: number; pinned: boolean; locked: boolean };
  setPin: (enabled: boolean) => Promise<void>;
  setPreset: (preset: 'compact' | 'reading') => Promise<void>;
  getSide: () => 'left' | 'right';
  setSide: (side: 'left' | 'right') => void;
  openSampleBrief: () => Promise<void>;
  onFinish: (reason: 'complete' | 'skip') => void;
  notify: (message: string) => void;
};

export type OnboardingView = {
  open: (step?: OnboardingStep) => void;
  close: () => void;
  escape: () => boolean;
  isOpen: () => boolean;
  refresh: (kind?: 'appearance' | 'all') => void;
};

export function createOnboarding(root: HTMLElement, host: OnboardingHost): OnboardingView {
  let step: OnboardingStep = 'library';
  let openState = false;
  let agentStatus: AgentSetupStatus = browserAgentStatus;
  let agentPrefs = readAgentPreferences();
  let intakeEnabled = readIntakeEnabled();
  let keptAppearance: Appearance = appearance();
  let busyAction = false;
  let copiedId: string | null = null;

  const stepIndex = () => ONBOARDING_STEPS.findIndex(s => s.id === step);

  function setStep(next: OnboardingStep) {
    restoreAppearancePreview();
    step = next;
    render();
    if (next === 'agents' && host.desktop) {
      void host.getAgentSetup().then(status => { agentStatus = status; if (openState && step === 'agents') render(); }).catch(() => undefined);
    }
  }

  function restoreAppearancePreview() {
    if (appearance() !== keptAppearance) applyAppearance(keptAppearance);
  }

  function finish(reason: 'complete' | 'skip') {
    restoreAppearancePreview();
    openState = false;
    root.hidden = true;
    root.replaceChildren();
    host.onFinish(reason);
  }

  async function copyMcp(id: string) {
    try {
      await navigator.clipboard.writeText(agentStatus.mcpJson);
      copiedId = id;
      render();
      setTimeout(() => { if (copiedId === id) { copiedId = null; if (openState && step === 'agents') render(); } }, 1800);
    } catch {
      host.notify('Could not copy MCP config to clipboard.');
    }
  }

  function renderHeader(): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'onboarding-bar';
    const tabs = document.createElement('nav');
    tabs.className = 'onboarding-tabs';
    tabs.setAttribute('aria-label', 'Setup steps');
    const currentIdx = stepIndex();
    for (let i = 0; i < ONBOARDING_STEPS.length; i++) {
      const entry = ONBOARDING_STEPS[i]!;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'onboarding-tab';
      btn.dataset.step = entry.id;
      if (entry.id === step) btn.setAttribute('aria-current', 'step');
      btn.append(document.createTextNode(entry.label));
      if (i < currentIdx) {
        const chk = document.createElement('span');
        chk.className = 'onboarding-tab-check';
        chk.setAttribute('aria-hidden', 'true');
        chk.textContent = '✓';
        btn.append(chk);
      }
      btn.onclick = () => setStep(entry.id);
      tabs.append(btn);
    }
    const right = document.createElement('div');
    right.className = 'onboarding-bar-right';
    const counter = document.createElement('span');
    counter.className = 'onboarding-counter';
    counter.textContent = `${currentIdx + 1} / ${ONBOARDING_STEPS.length}`;
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'onboarding-skip-top';
    skip.textContent = 'Skip setup';
    skip.onclick = () => finish('skip');
    right.append(counter, skip);
    bar.append(tabs, right);
    return bar;
  }

  function renderLibraryStep(top: HTMLElement, foot: HTMLElement) {
    const head = document.createElement('div');
    head.className = 'onboarding-head';
    head.innerHTML = '<h2>Your library</h2><p>Link folders where your documents live. Files are never copied or edited — subfolders become shelves.</p>';
    top.append(head);

    const addStrip = document.createElement('div');
    addStrip.className = 'onboarding-add-strip';
    addStrip.innerHTML = `<span class="onboarding-add-copy">${folderPlusIcon}<span>${host.desktop ? 'Choose a folder to index in place' : 'Add local files to try the library'}</span></span>`;
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'onboarding-choose';
    choose.textContent = host.desktop ? 'Choose folder…' : 'Add files…';
    choose.disabled = busyAction;
    choose.onclick = () => {
      if (!host.desktop) { host.addFiles(); return; }
      busyAction = true;
      choose.disabled = true;
      choose.textContent = 'Indexing…';
      void host.indexFolder()
        .then(() => render())
        .catch(err => host.notify(err instanceof Error ? err.message : String(err)))
        .finally(() => { busyAction = false; if (openState && step === 'library') render(); });
    };
    addStrip.append(choose);
    top.append(addStrip);

    const overview = summarizeLibrary(host.getLibrary());
    const foldersWrap = document.createElement('div');
    foldersWrap.className = 'onboarding-folders';
    if (overview.folders.length) {
      for (const folder of overview.folders) {
        const row = document.createElement('div');
        row.className = 'onboarding-folder-row';
        const main = document.createElement('div');
        main.className = 'onboarding-folder-main';
        const name = document.createElement('span');
        name.className = 'onboarding-folder-name';
        name.textContent = folder.name;
        const path = document.createElement('span');
        path.className = 'onboarding-folder-path';
        path.textContent = folder.path;
        path.title = folder.path;
        main.append(name, path);
        const meta = document.createElement('span');
        meta.className = 'onboarding-folder-meta';
        meta.textContent = `${folder.breakdown}${folder.shelves ? ` · ${folder.shelves} ${folder.shelves === 1 ? 'shelf' : 'shelves'}` : ''}`;
        row.append(main, meta);
        foldersWrap.append(row);
      }
    } else if (overview.totalDocuments > 0) {
      const note = document.createElement('p');
      note.className = 'onboarding-empty-note';
      note.textContent = `${overview.totalDocuments} ${overview.totalDocuments === 1 ? 'document' : 'documents'} already in your library.`;
      foldersWrap.append(note);
    } else {
      const note = document.createElement('p');
      note.className = 'onboarding-empty-note';
      note.textContent = 'No folders linked yet. You can link folders anytime from Library → Sources… or drop files straight onto the window.';
      foldersWrap.append(note);
    }
    top.append(foldersWrap);

    if (overview.previewDocs.length) {
      const prevSec = document.createElement('div');
      prevSec.className = 'onboarding-section';
      const pHead = document.createElement('div');
      pHead.className = 'onboarding-preview-head';
      const left = document.createElement('span');
      left.textContent = `PREVIEW · ${overview.totalDocuments} ${overview.totalDocuments === 1 ? 'DOCUMENT' : 'DOCUMENTS'}${overview.totalShelves ? ` · ${overview.totalShelves} ${overview.totalShelves === 1 ? 'SHELF' : 'SHELVES'}` : ''}`;
      const right = document.createElement('span');
      right.textContent = 'Generated covers for files without one';
      pHead.append(left, right);

      const covers = document.createElement('div');
      covers.className = 'onboarding-covers';
      for (const doc of overview.previewDocs) {
        const slot = document.createElement('div');
        slot.className = 'onboarding-cover-slot';
        const title = displayTitle(doc, undefined, true);
        const media = tileMedia({
          path: doc.path,
          name: doc.name,
          format: doc.format,
          title,
          label: title,
          seed: coverSeedOf(doc),
          shelfId: doc.collectionIds?.[0],
          ratio: coverRatio,
          missing: doc.availability === 'missing',
          generated: true,
          thumbnailable: false,
        }, scheme());
        slot.append(media);
        covers.append(slot);
      }
      prevSec.append(pHead, covers);
      top.append(prevSec);
    }

    const intakeSec = document.createElement('div');
    intakeSec.className = 'onboarding-section';
    const intakeRow = document.createElement('div');
    intakeRow.className = 'onboarding-row';
    const lbl = document.createElement('span');
    lbl.className = 'onboarding-label';
    lbl.textContent = 'INTAKE';
    const ctrl = document.createElement('div');
    ctrl.className = 'onboarding-control';
    const col = document.createElement('div');
    col.className = 'onboarding-control-col';
    const title = document.createElement('span');
    title.className = 'onboarding-row-title';
    title.textContent = 'Review new arrivals in Intake';
    const sub = document.createElement('span');
    sub.className = 'onboarding-subtext';
    sub.textContent = 'Adds Hold My Brief to Open With only — never changes your default PDF app.';
    col.append(title, sub);
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'settings-switch';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(intakeEnabled));
    sw.setAttribute('aria-label', 'Review new arrivals in Intake');
    sw.innerHTML = '<span aria-hidden="true"></span>';
    sw.onclick = () => {
      intakeEnabled = !intakeEnabled;
      writeIntakeEnabled(intakeEnabled);
      sw.setAttribute('aria-checked', String(intakeEnabled));
    };
    ctrl.append(col, sw);
    intakeRow.append(lbl, ctrl);
    intakeSec.append(intakeRow);
    top.append(intakeSec);

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'onboarding-ghost';
    back.textContent = '← Back';
    back.onclick = () => finish('skip');
    const acts = document.createElement('div');
    acts.className = 'onboarding-foot-actions';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'onboarding-ghost';
    skip.textContent = 'Skip for now';
    skip.onclick = () => setStep('agents');
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'primary onboarding-primary';
    next.textContent = 'Continue →';
    next.onclick = () => setStep('agents');
    acts.append(skip, next);
    foot.append(back, acts);
  }

  function renderAgentsStep(top: HTMLElement, foot: HTMLElement) {
    const head = document.createElement('div');
    head.className = 'onboarding-head';
    head.innerHTML = '<h2>Local agents</h2><p>Let terminal agents push live briefs, jump to pages, and receive your selections. Driven directly from your terminal — no API key needed.</p>';
    top.append(head);

    const control = host.getControl();
    const sockSec = document.createElement('div');
    sockSec.className = 'onboarding-section';
    const sockRow = document.createElement('div');
    sockRow.className = 'onboarding-socket-row';
    const sockTitle = document.createElement('span');
    sockTitle.className = 'onboarding-socket-title';
    sockTitle.innerHTML = 'Local CLI &amp; agents <kbd>hmb</kbd>';

    const sockRight = document.createElement('div');
    sockRight.className = 'onboarding-socket-right';
    if (host.desktop) {
      if (agentStatus.cliInstalled) {
        const st = document.createElement('span');
        st.className = control.enabled && control.running ? 'onboarding-status-ok' : 'onboarding-status-muted';
        st.textContent = control.enabled && control.running ? 'On PATH · Private socket ready' : control.enabled ? 'On PATH · Socket starting' : 'Socket off';
        sockRight.append(st);
      } else if (agentStatus.canInstallCli) {
        const installCliBtn = document.createElement('button');
        installCliBtn.type = 'button';
        installCliBtn.className = 'onboarding-inline-btn';
        installCliBtn.textContent = 'Install hmb to PATH';
        installCliBtn.onclick = () => {
          installCliBtn.disabled = true;
          installCliBtn.textContent = 'Installing…';
          void host.installCli()
            .then(status => { agentStatus = status; host.notify('Installed hmb to ~/.local/bin/hmb'); render(); })
            .catch(err => host.notify(err instanceof Error ? err.message : String(err)))
            .finally(() => { if (openState && step === 'agents') render(); });
        };
        sockRight.append(installCliBtn);
      } else {
        const st = document.createElement('span');
        st.className = 'onboarding-status-muted';
        st.textContent = control.enabled ? 'Private socket ready' : 'Socket off';
        sockRight.append(st);
      }
    } else {
      const st = document.createElement('span');
      st.className = 'onboarding-status-muted';
      st.textContent = 'Desktop app required for local socket';
      sockRight.append(st);
    }

    const sockSwitch = document.createElement('button');
    sockSwitch.type = 'button';
    sockSwitch.className = 'settings-switch';
    sockSwitch.setAttribute('role', 'switch');
    sockSwitch.setAttribute('aria-checked', String(host.desktop ? control.enabled : true));
    sockSwitch.setAttribute('aria-label', 'Local CLI and agents');
    sockSwitch.disabled = !host.desktop;
    sockSwitch.innerHTML = '<span aria-hidden="true"></span>';
    sockSwitch.onclick = () => {
      const nextEnabled = sockSwitch.getAttribute('aria-checked') !== 'true';
      void host.setControl(nextEnabled).then(() => render()).catch(err => host.notify(err instanceof Error ? err.message : String(err)));
    };
    sockRight.append(sockSwitch);
    sockRow.append(sockTitle, sockRight);
    sockSec.append(sockRow);
    top.append(sockSec);

    // Detected terminal agents
    const detSec = document.createElement('div');
    detSec.className = 'onboarding-section';
    const detRow = document.createElement('div');
    detRow.className = 'onboarding-row is-top is-stack-compact';
    const detLbl = document.createElement('span');
    detLbl.className = 'onboarding-label';
    detLbl.textContent = 'DETECTED';
    const list = document.createElement('div');
    list.className = 'onboarding-agents';

    for (const agent of agentStatus.agents) {
      const row = document.createElement('div');
      row.className = 'onboarding-agent-row';
      const info = document.createElement('div');
      info.className = 'onboarding-agent-info';
      const dot = document.createElement('span');
      dot.className = 'onboarding-agent-dot';
      dot.style.setProperty('--agent-color', agentDots[agent.id] ?? 'var(--accent)');
      const name = document.createElement('span');
      name.className = 'onboarding-agent-name';
      name.textContent = agent.name;
      const detail = document.createElement('span');
      detail.className = 'onboarding-agent-detail';
      detail.textContent = agent.detail;
      info.append(dot, name, detail);

      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'onboarding-inline-btn';
      if (agent.status === 'linked' || agent.status === 'ready') {
        action.classList.add('is-ok');
        action.textContent = `✓ ${agent.actionLabel}`;
        action.disabled = true;
      } else if (agent.status === 'installable') {
        action.textContent = agent.actionLabel;
        action.disabled = !host.desktop;
        action.onclick = () => {
          action.disabled = true;
          action.textContent = 'Installing…';
          void host.installSkill(agent.id)
            .then(status => { agentStatus = status; host.notify(`Installed Hold My Brief skill for ${agent.name}`); render(); })
            .catch(err => host.notify(err instanceof Error ? err.message : String(err)))
            .finally(() => { if (openState && step === 'agents') render(); });
        };
      } else {
        action.textContent = copiedId === agent.id ? '✓ Copied' : agent.actionLabel;
        action.onclick = () => void copyMcp(agent.id);
      }
      row.append(info, action);
      list.append(row);
    }
    detRow.append(detLbl, list);
    detSec.append(detRow);
    top.append(detSec);

    // Arrival cue + Your place (exact bare word-choices from Settings)
    const presSec = document.createElement('div');
    presSec.className = 'onboarding-section';

    const arrivalRow = document.createElement('div');
    arrivalRow.className = 'onboarding-row';
    const arrivalLbl = document.createElement('span');
    arrivalLbl.className = 'onboarding-label';
    arrivalLbl.id = 'onboarding-arrival-label';
    arrivalLbl.textContent = 'ARRIVAL';
    const arrivalChoices = document.createElement('div');
    arrivalChoices.className = 'choices';
    arrivalChoices.setAttribute('role', 'radiogroup');
    arrivalChoices.setAttribute('aria-labelledby', arrivalLbl.id);
    const arrivals: [AgentArrival, string][] = [['edge', 'Edge glow'], ['spotlight', 'Spotlight'], ['icon', 'Icon only']];
    for (const [id, label] of arrivals) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.arrival = id;
      btn.textContent = label;
      btn.onclick = () => {
        agentPrefs = { ...agentPrefs, arrival: id };
        writeAgentPreferences(agentPrefs);
        check(arrivalChoices, item => item.dataset.arrival === agentPrefs.arrival);
      };
      arrivalChoices.append(btn);
    }
    radioGroup(arrivalChoices, true);
    check(arrivalChoices, item => item.dataset.arrival === agentPrefs.arrival);
    arrivalRow.append(arrivalLbl, arrivalChoices);

    const placeRow = document.createElement('div');
    placeRow.className = 'onboarding-row';
    const placeLbl = document.createElement('span');
    placeLbl.className = 'onboarding-label';
    placeLbl.id = 'onboarding-place-label';
    placeLbl.textContent = 'YOUR PLACE';
    const placeChoices = document.createElement('div');
    placeChoices.className = 'choices';
    placeChoices.setAttribute('role', 'radiogroup');
    placeChoices.setAttribute('aria-labelledby', placeLbl.id);
    const places: [AgentPlace, string][] = [['move', 'Move, offer Back'], ['ask', 'Ask first']];
    for (const [id, label] of places) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.place = id;
      btn.textContent = label;
      btn.onclick = () => {
        agentPrefs = { ...agentPrefs, place: id };
        writeAgentPreferences(agentPrefs);
        check(placeChoices, item => item.dataset.place === agentPrefs.place);
      };
      placeChoices.append(btn);
    }
    radioGroup(placeChoices, true);
    check(placeChoices, item => item.dataset.place === agentPrefs.place);
    placeRow.append(placeLbl, placeChoices);

    const tipRow = document.createElement('div');
    tipRow.className = 'onboarding-tip-row';
    const tip = document.createElement('span');
    tip.className = 'onboarding-tip-mono';
    tip.textContent = mac() ? 'Send back anytime: ⌘⇧↵ selection · ⌘⇧A area box' : 'Send back anytime: Ctrl+Shift+Enter selection · Ctrl+Shift+A area box';
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'onboarding-link-btn';
    testBtn.textContent = 'Test brief ↗';
    testBtn.onclick = () => { finish('complete'); void host.openSampleBrief(); };
    tipRow.append(tip, testBtn);

    presSec.append(arrivalRow, placeRow, tipRow);
    top.append(presSec);

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'onboarding-ghost';
    back.textContent = '← Back';
    back.onclick = () => setStep('library');
    const acts = document.createElement('div');
    acts.className = 'onboarding-foot-actions';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'onboarding-ghost';
    skip.textContent = 'Skip for now';
    skip.onclick = () => setStep('look');
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'primary onboarding-primary';
    next.textContent = 'Continue →';
    next.onclick = () => setStep('look');
    acts.append(skip, next);
    foot.append(back, acts);
  }

  function renderLookStep(top: HTMLElement, foot: HTMLElement) {
    keptAppearance = appearance();
    const head = document.createElement('div');
    head.className = 'onboarding-head';
    head.innerHTML = '<h2>Look &amp; window posture</h2><p>Hover any disc to preview across the window, click to keep. Pick how Hold My Brief sits beside your work.</p>';
    top.append(head);

    const appSec = document.createElement('div');
    appSec.className = 'onboarding-section';

    // MODE
    const modeRow = document.createElement('div');
    modeRow.className = 'onboarding-row';
    const modeLbl = document.createElement('span');
    modeLbl.className = 'onboarding-label';
    modeLbl.id = 'onboarding-mode-label';
    modeLbl.textContent = 'MODE';
    const modeGroup = document.createElement('div');
    modeGroup.className = 'choices';
    modeGroup.setAttribute('role', 'radiogroup');
    modeGroup.setAttribute('aria-labelledby', modeLbl.id);
    for (const [id, label] of [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as [AppearanceMode, string][]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.mode = id;
      btn.textContent = label;
      btn.onclick = () => { keptAppearance = { ...keptAppearance, mode: id }; saveAppearance(keptAppearance); syncAppearanceControls(); };
      modeGroup.append(btn);
    }
    radioGroup(modeGroup, true);
    modeRow.append(modeLbl, modeGroup);

    // THEME & GLOW discs (reusing exact .theme-card / .theme-disc CSS from style.css!)
    const discCard = (palette: Palette) => `<button type="button" class="theme-card" role="radio" data-choice="${palette}" aria-label="${paletteNames[palette]}" title="${paletteNames[palette]}"><span class="theme-disc" data-palette="${palette}"></span></button>`;

    const themeRowWrap = document.createElement('div');
    themeRowWrap.className = 'onboarding-row';
    themeRowWrap.innerHTML = `<span class="onboarding-label" id="onboarding-theme-label">THEME</span><div class="theme-row" role="radiogroup" aria-labelledby="onboarding-theme-label">${palettes.map(discCard).join('')}</div>`;
    const glowRowWrap = document.createElement('div');
    glowRowWrap.className = 'onboarding-row';
    glowRowWrap.innerHTML = `<span class="onboarding-label" id="onboarding-glow-label">GLOW</span><div class="theme-row theme-row-glow" role="radiogroup" aria-labelledby="onboarding-glow-label">${glows.map(discCard).join('')}</div>`;
    const hint = document.createElement('p');
    hint.className = 'onboarding-hint';
    hint.setAttribute('aria-live', 'polite');

    const themeRows = [themeRowWrap.querySelector<HTMLElement>('.theme-row')!, glowRowWrap.querySelector<HTMLElement>('.theme-row')!];
    const readyLine = document.createElement('p');
    readyLine.className = 'onboarding-ready-line';

    function syncReadyLine() {
      const overview = summarizeLibrary(host.getLibrary());
      const libPart = overview.folders.length
        ? `${overview.folders.length} ${overview.folders.length === 1 ? 'folder' : 'folders'} (${overview.totalDocuments} docs)`
        : overview.totalDocuments ? `${overview.totalDocuments} docs` : 'No folders yet';
      const linkedAgents = agentStatus.agents.filter(a => a.status === 'linked' || a.status === 'ready').length;
      const agentPart = host.desktop
        ? (host.getControl().enabled ? `hmb${linkedAgents ? ` + ${linkedAgents} ${linkedAgents === 1 ? 'agent' : 'agents'}` : ' ready'}` : 'Agents off')
        : 'Browser preview';
      const themePart = `${paletteNames[keptAppearance.palette]}${host.desktop && host.getWindow().pinned ? ' · Pinned' : ''}`;
      readyLine.textContent = `Ready: ${libPart} · ${agentPart} · ${themePart}`;
    }

    function syncAppearanceControls() {
      const shown = appearance();
      const previewing = shown.palette !== keptAppearance.palette;
      const fixed = isGlow(shown.palette);
      check(modeGroup, item => item.dataset.mode === (fixed ? schemeOf(shown) : keptAppearance.mode));
      for (const btn of modeGroup.querySelectorAll<HTMLButtonElement>('[data-mode]')) btn.disabled = fixed;
      for (const row of themeRows) check(row, item => item.dataset.choice === keptAppearance.palette);
      for (const card of appSec.querySelectorAll<HTMLElement>('.theme-card')) card.toggleAttribute('data-previewing', previewing && card.dataset.choice === shown.palette);
      const nameSpan = document.createElement('span');
      nameSpan.className = 'appearance-name';
      nameSpan.textContent = paletteNames[shown.palette];
      hint.toggleAttribute('data-previewing', previewing);
      hint.replaceChildren(nameSpan, previewing ? ` · Click to keep, or move away for ${paletteNames[keptAppearance.palette]}.` : isGlow(keptAppearance.palette) ? ' · Glow themes have one mode.' : ' · Hover to preview, click to keep.');
      syncReadyLine();
    }

    for (const row of themeRows) {
      radioGroup(row, false);
      row.addEventListener('click', event => {
        const chosen = (event.target as Element).closest<HTMLElement>('[data-choice]')?.dataset.choice as Palette | undefined;
        if (!chosen) return;
        keptAppearance = { ...keptAppearance, palette: chosen };
        saveAppearance(keptAppearance);
        syncAppearanceControls();
      });
      for (const card of row.querySelectorAll<HTMLElement>('.theme-card')) {
        const pal = card.dataset.choice as Palette;
        card.addEventListener('pointerenter', () => { if (pal !== keptAppearance.palette) { applyAppearance({ ...keptAppearance, palette: pal }); syncAppearanceControls(); } });
        card.addEventListener('focus', () => { if (pal !== keptAppearance.palette) { applyAppearance({ ...keptAppearance, palette: pal }); syncAppearanceControls(); } });
      }
      row.addEventListener('pointerleave', () => { restoreAppearancePreview(); syncAppearanceControls(); });
      row.addEventListener('focusout', event => {
        if (!themeRows.some(other => other.contains(event.relatedTarget as Node | null))) { restoreAppearancePreview(); syncAppearanceControls(); }
      });
    }

    appSec.append(modeRow, themeRowWrap, glowRowWrap, hint);
    top.append(appSec);

    // Posture & Library Side
    const postSec = document.createElement('div');
    postSec.className = 'onboarding-section';

    if (host.desktop) {
      const winState = host.getWindow();
      const winRow = document.createElement('div');
      winRow.className = 'onboarding-row';
      const winLbl = document.createElement('span');
      winLbl.className = 'onboarding-label';
      winLbl.id = 'onboarding-window-label';
      winLbl.textContent = 'WINDOW';
      const winChoices = document.createElement('div');
      winChoices.className = 'choices';
      winChoices.setAttribute('role', 'radiogroup');
      winChoices.setAttribute('aria-labelledby', winLbl.id);
      const isReading = winState.width >= 600;
      for (const [id, label] of [['compact', 'Compact 420 × 620'], ['reading', 'Reading 760 × 900']] as const) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('role', 'radio');
        btn.dataset.preset = id;
        btn.textContent = label;
        btn.onclick = () => {
          void host.setPreset(id).then(() => check(winChoices, item => item.dataset.preset === id));
        };
        winChoices.append(btn);
      }
      radioGroup(winChoices, true);
      check(winChoices, item => item.dataset.preset === (isReading ? 'reading' : 'compact'));
      winRow.append(winLbl, winChoices);

      const pinRow = document.createElement('div');
      pinRow.className = 'onboarding-row';
      const pinLbl = document.createElement('span');
      pinLbl.className = 'onboarding-label';
      pinLbl.textContent = 'KEEP ON TOP';
      const pinCtrl = document.createElement('div');
      pinCtrl.className = 'onboarding-control';
      const pinTxt = document.createElement('span');
      pinTxt.className = 'onboarding-row-title';
      pinTxt.textContent = mac() ? 'Float above your editor and terminal (⌘⇧T)' : 'Float above your editor and terminal (Ctrl+Shift+T)';
      const pinSw = document.createElement('button');
      pinSw.type = 'button';
      pinSw.className = 'settings-switch';
      pinSw.setAttribute('role', 'switch');
      pinSw.setAttribute('aria-checked', String(winState.pinned));
      pinSw.setAttribute('aria-label', 'Keep on top');
      pinSw.innerHTML = '<span aria-hidden="true"></span>';
      pinSw.onclick = () => {
        const nextPin = pinSw.getAttribute('aria-checked') !== 'true';
        void host.setPin(nextPin).then(() => { pinSw.setAttribute('aria-checked', String(host.getWindow().pinned)); syncReadyLine(); });
      };
      pinCtrl.append(pinTxt, pinSw);
      pinRow.append(pinLbl, pinCtrl);
      postSec.append(winRow, pinRow);
    }

    const sideRow = document.createElement('div');
    sideRow.className = 'onboarding-row';
    const sideLbl = document.createElement('span');
    sideLbl.className = 'onboarding-label';
    sideLbl.id = 'onboarding-side-label';
    sideLbl.textContent = 'LIBRARY';
    const sideChoices = document.createElement('div');
    sideChoices.className = 'choices';
    sideChoices.setAttribute('role', 'radiogroup');
    sideChoices.setAttribute('aria-labelledby', sideLbl.id);
    for (const [id, label] of [['left', 'Left'], ['right', 'Right']] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.side = id;
      btn.textContent = label;
      btn.onclick = () => { host.setSide(id); check(sideChoices, item => item.dataset.side === id); };
      sideChoices.append(btn);
    }
    radioGroup(sideChoices, true);
    check(sideChoices, item => item.dataset.side === host.getSide());
    sideRow.append(sideLbl, sideChoices);
    postSec.append(sideRow);
    top.append(postSec);

    const readySec = document.createElement('div');
    readySec.className = 'onboarding-section';
    readySec.append(readyLine);
    top.append(readySec);

    syncAppearanceControls();

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'onboarding-ghost';
    back.textContent = '← Back';
    back.onclick = () => setStep('agents');
    const acts = document.createElement('div');
    acts.className = 'onboarding-foot-actions';
    const sample = document.createElement('button');
    sample.type = 'button';
    sample.className = 'onboarding-ghost';
    sample.textContent = 'Try a sample brief';
    sample.onclick = () => { finish('complete'); void host.openSampleBrief(); };
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'primary onboarding-primary';
    done.textContent = 'Open Home →';
    done.onclick = () => finish('complete');
    acts.append(sample, done);
    foot.append(back, acts);
  }

  function render() {
    if (!openState) return;
    const inner = document.createElement('div');
    inner.className = 'onboarding-inner';
    const top = document.createElement('div');
    top.className = 'onboarding-top';
    top.append(renderHeader());
    const foot = document.createElement('div');
    foot.className = 'onboarding-foot';

    if (step === 'library') renderLibraryStep(top, foot);
    else if (step === 'agents') renderAgentsStep(top, foot);
    else renderLookStep(top, foot);

    inner.append(top, foot);
    root.replaceChildren(inner);
  }

  function handleEscape(): boolean {
    if (!openState) return false;
    if (step === 'look' && appearance() !== keptAppearance) { restoreAppearancePreview(); render(); return true; }
    finish('skip');
    return true;
  }

  return {
    open(initialStep: OnboardingStep = 'library') {
      step = initialStep;
      openState = true;
      keptAppearance = appearance();
      root.hidden = false;
      render();
      if (host.desktop) {
        void host.getAgentSetup().then(status => {
          agentStatus = status;
          if (openState && (step === 'agents' || step === 'look')) render();
        }).catch(() => undefined);
      }
      root.querySelector<HTMLElement>('.onboarding-tab[aria-current=step]')?.focus();
    },
    close() {
      if (!openState) return;
      restoreAppearancePreview();
      openState = false;
      root.hidden = true;
      root.replaceChildren();
    },
    escape: handleEscape,
    isOpen: () => openState,
    refresh(kind: 'appearance' | 'all' = 'all') {
      if (!openState) return;
      if (kind === 'appearance' && step !== 'library') return;
      render();
    },
  };
}
