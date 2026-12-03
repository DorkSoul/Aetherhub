import { describe, expect, it } from 'vitest';
import { gameTypeLabel, rulesMode, typePatch } from '@aetherhub/shared';
import { Lobby } from '../src/games/lobby';

const host = { id: 1, username: 'host', isAdmin: false };
const make = (settings: Record<string, unknown>) => new Lobby(host.id, { name: 'host', color: '#fff' }, settings, null);

describe('lobby game type and rules', () => {
  it('splits the game type into kind and rules mode', () => {
    expect(rulesMode({ type: 'sandbox' })).toBe('sandbox');
    expect(rulesMode({ type: 'rules' })).toBe('rules');
    // events from before the choice existed were rules enforced
    expect(rulesMode({ type: 'draft' })).toBe('rules');
    expect(rulesMode({ type: 'sealed', enforced: false })).toBe('sandbox');
    expect(typePatch('constructed', 'rules')).toEqual({ type: 'rules' });
    expect(typePatch('draft', 'sandbox')).toEqual({ type: 'draft', enforced: false });
    expect(gameTypeLabel({ type: 'draft', enforced: false })).toBe('Draft · sandbox');
  });

  it('a sandbox draft takes no AI drafters; a rules enforced one does', () => {
    const l = make({ type: 'draft', enforced: false, maxPlayers: 3 });
    expect(() => l.sit(host, 1, { ai: 'Normal' })).toThrow(/rules enforced/);
    l.updateSettings(host, { enforced: true });
    l.sit(host, 1, { ai: 'Normal' });
    expect(l.slots[1].kind).toBe('ai');
  });

  it('switching an event to sandbox with AIs seated needs removeAi, which empties their seats', () => {
    const l = make({ type: 'sealed', maxPlayers: 3 });
    l.sit(host, 1, { ai: 'Normal' });
    expect(() => l.updateSettings(host, { enforced: false })).toThrow(/rules enforced/);
    l.updateSettings(host, { enforced: false, removeAi: true });
    expect(l.slots[1].kind).toBe('open');
    expect(rulesMode(l.settings)).toBe('sandbox');
  });

  it('changing the kind keeps the rules mode the client sends', () => {
    const l = make({ type: 'rules', maxPlayers: 3 });
    l.sit(host, 1, { ai: 'Normal' });
    l.updateSettings(host, typePatch('draft', 'rules'));
    expect(l.slots[1].kind).toBe('ai');
    expect(rulesMode(l.settings)).toBe('rules');
  });

  it('the draft pick timer is off unless the host turns it on', () => {
    expect(make({ type: 'draft' }).settings.pickTimer).toBeFalsy();
  });
});

describe('planar and scheme decks for a seat', () => {
  const ref = (id: number, format: string, sections: ('planar' | 'schemes')[]) => ({ id, name: `Deck ${id}`, owner: 'host', format, sections });

  it('a main deck without planes or schemes takes a separate planar and scheme deck', () => {
    const l = make({ type: 'sandbox', planechase: true, archenemy: true });
    l.sit(host, 0, { userId: host.id });
    l.setDeck(host, 0, ref(1, 'commander', []));
    l.setDeck(host, 0, ref(2, 'planar', ['planar']), 'planar');
    l.setDeck(host, 0, ref(3, 'schemes', ['schemes']), 'schemes');
    expect(l.slots[0]).toMatchObject({ deckId: 1, deckSections: [], planarDeck: { id: 2 }, schemeDeck: { id: 3 } });
    l.setDeck(host, 0, null, 'schemes');
    expect(l.slots[0]).toMatchObject({ schemeDeck: null, planarDeck: { id: 2 } });
  });

  it('refuses a planar deck as the main deck and a deck without planes as the planar deck', () => {
    const l = make({ type: 'sandbox', planechase: true });
    l.sit(host, 0, { userId: host.id });
    expect(() => l.setDeck(host, 0, ref(2, 'planar', ['planar']))).toThrow(/planar deck/);
    expect(() => l.setDeck(host, 0, ref(1, 'commander', []), 'planar')).toThrow(/no planes/);
    // a Planechase precon (a game format with a Planar section) works as a planar deck
    l.setDeck(host, 0, ref(4, 'commander', ['planar']), 'planar');
    expect(l.slots[0]).toMatchObject({ planarDeck: { id: 4 } });
  });

  it('a main deck with its own planes replaces the separate planar deck', () => {
    const l = make({ type: 'sandbox', planechase: true });
    l.sit(host, 0, { userId: host.id });
    l.setDeck(host, 0, ref(1, 'commander', []));
    l.setDeck(host, 0, ref(2, 'planar', ['planar']), 'planar');
    l.setDeck(host, 0, ref(5, 'commander', ['planar']));
    expect(l.slots[0]).toMatchObject({ deckId: 5, deckSections: ['planar'], planarDeck: null });
  });

  it('keeps the seat decks when the lobby is saved and loaded', () => {
    const l = make({ type: 'sandbox', planechase: true });
    l.sit(host, 0, { userId: host.id });
    l.setDeck(host, 0, ref(1, 'commander', []));
    l.setDeck(host, 0, ref(2, 'planar', ['planar']), 'planar');
    const back = Lobby.fromJSON(JSON.parse(JSON.stringify(l.toJSON())));
    expect(back.slots[0]).toMatchObject({ planarDeck: { id: 2 }, deckSections: [] });
  });
});
