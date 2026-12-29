// Part of Vela. <vela-row name="…">: a line of vela_rows.ts in a card of the
// settings. A line with a page opens it below itself, in a frame: such a page
// belongs to the built-in extension, and only that one can reach its options.

import 'chrome://resources/cr_elements/cr_expand_button/cr_expand_button.js';
import 'chrome://resources/cr_elements/cr_link_row/cr_link_row.js';

import {CrLitElement} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {RouteObserverMixinLit, Router} from '../router.js';

import {getCss} from './vela_row.css.js';
import {getHtml} from './vela_row.html.js';
import type {Row} from './vela_rows.js';
import {addressOf, CORE_ORIGIN, ROWS, say, syncHint} from './vela_rows.js';

const SYNC_STATE = 'vela.sync.state';

const VelaRowElementBase = RouteObserverMixinLit(CrLitElement);

export class VelaRowElement extends VelaRowElementBase {
  static get is() {
    return 'vela-row';
  }

  static override get styles() {
    return getCss();
  }

  override render() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      name: {type: String},
      expanded_: {type: Boolean},
      state_: {type: String},
    };
  }

  accessor name: string = '';
  protected accessor expanded_: boolean = false;
  protected accessor state_: string = '';

  private onMessage_ = (event: MessageEvent) => {
    const frame = this.shadowRoot.querySelector('iframe');
    const height = event.data?.velaHeight;
    if (frame && event.source === frame.contentWindow &&
        event.origin === CORE_ORIGIN && Number.isFinite(height)) {
      frame.style.height = `${height}px`;
    }
  };

  private onPrefs_ = (prefs: chrome.settingsPrivate.PrefObject[]) => {
    const pref = prefs.find(each => each.key === SYNC_STATE);
    if (pref) {
      this.state_ = pref.value;
    }
  };

  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener('message', this.onMessage_);
    if (this.name === 'sync') {
      chrome.settingsPrivate.onPrefsChanged.addListener(this.onPrefs_);
      chrome.settingsPrivate.getPref(SYNC_STATE)
          .then(pref => this.onPrefs_([pref]));
    }
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('message', this.onMessage_);
    chrome.settingsPrivate.onPrefsChanged.removeListener(this.onPrefs_);
  }

  // An address like chrome://settings/pages?vela=speech opens that row.
  override async currentRouteChanged() {
    if (!this.name ||
        Router.getInstance().getQueryParameters().get('vela') !== this.name) {
      return;
    }
    this.expanded_ = true;
    await this.updateComplete;
    // The section may only be appearing.
    requestAnimationFrame(() => this.scrollIntoView({block: 'start'}));
  }

  protected onExpandedChanged_(event: CustomEvent<{value: boolean}>) {
    this.expanded_ = event.detail.value;
  }

  protected onLinkClick_() {
    if (!this.getAddress_().startsWith('/')) {
      window.location.href = this.getAddress_();
      return;
    }
    const url = new URL(this.getAddress_(), window.location.origin);
    const router = Router.getInstance();
    router.navigateTo(
        router.getRouteForPath(url.pathname)!, url.searchParams,
        /*removeSearch=*/ true);
  }

  private row_(): Row {
    return ROWS[this.name] ?? {};
  }

  protected getKind_(): string {
    return this.row_().href ? 'link' :
        this.row_().page && !this.row_().open ? 'page' : 'text';
  }

  protected getLabel_(): string {
    return say(this.row_().label);
  }

  protected getHint_(): string {
    return this.name === 'sync' ? syncHint(this.state_) : say(this.row_().hint);
  }

  protected getFind_(): string {
    return ' ' + say(this.row_().find);
  }

  protected getAddress_(): string {
    return addressOf(this.row_());
  }

  protected showsFrame_(): boolean {
    return Boolean(this.row_().page && (this.row_().open || this.expanded_));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'vela-row': VelaRowElement;
  }
}

customElements.define(VelaRowElement.is, VelaRowElement);
