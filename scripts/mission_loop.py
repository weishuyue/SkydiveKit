"""Bounded one-goal loop. No UI, credential access or provider dependency."""
from dataclasses import dataclass, field
from time import monotonic
from typing import Protocol
import json
import re


class Stop(RuntimeError):
    """Only use constant, public-safe labels. Never echo a window title or model reply."""


def require(ok, reason):
    if not ok:
        raise Stop(reason)


@dataclass
class Observation:
    target: str
    png: str = field(repr=False)
    note: str
    revision: int
    # Local verification evidence. Never include this in the planning request.
    state: dict = field(repr=False)
    captured: float = field(default_factory=monotonic)


class Observations(Protocol):
    """A future stream source can supply a fresh frame after a change."""
    def observe(self) -> Observation: ...
    def execute(self, action: dict, before: Observation) -> Observation: ...
    def check(self) -> None: ...


def within(buttons, x, y):
    return (type(x) is int and type(y) is int and 0 <= x < 780 and 0 <= y < 620 and
            any(b['x'] <= x < b['x'] + b['w'] and b['y'] <= y < b['y'] + b['h'] for b in buttons))


def matches(obs, parcel):
    return (obs.state.get('selected') == parcel and obs.state.get('trusted') is True
            and bool(re.fullmatch('[A-Z0-9]{6}', obs.state.get('code') or '')))


def policy(action, obs, parcel):
    # A rejected proposal is never adjusted, translated into a different
    # action or implicitly accepted on a subsequent frame.
    require(type(action) is dict, 'invalid_response')
    kind = action.get('kind')
    if kind == 'click' and obs.target == 'browser' and set(action) == {'kind', 'x', 'y'}:
        if not within(obs.state['buttons'], action['x'], action['y']):
            return 'No input sent. Select the center of a visible page button in image pixels.'
    elif kind == 'switch' and set(action) == {'kind', 'target', 'memory'}:
        require(action['target'] in ('browser', 'notepad') and action['target'] != obs.target,
                'switch_scope')
        require(isinstance(action['memory'], str) and 1 <= len(action['memory']) <= 512,
                'invalid_memory')
    elif kind == 'type' and obs.target == 'notepad' and set(action) == {'kind', 'text'}:
        require(not obs.note and matches(obs, parcel) and action['text'] == obs.state['code'],
                'write_not_authorized')
    elif kind == 'done' and set(action) == {'kind', 'message'}:
        require(isinstance(action['message'], str) and 1 <= len(action['message']) <= 512,
                'invalid_completion')
        require(obs.target == 'notepad' and matches(obs, parcel) and obs.note == obs.state['code'],
                'result_not_verified')
    else:
        raise Stop('action_not_authorized')
    return ''


def elapsed(start):
    return round((monotonic() - start) * 1000)


def run(source: Observations, propose, goal, parcel, log, limit=10, progress=None):
    require(1 <= limit <= 12, 'invalid_budget')
    history, feedback, retries = [], '', 0
    start = monotonic()
    obs = source.observe()
    for _ in range(limit):
        source.check()
        require(monotonic() - obs.captured < 35, 'expired_observation')
        require(monotonic() - start < 100, 'time_budget')
        entry = {'target': obs.target, 'revision': obs.revision, 'status': 'request_started'}
        log.append(entry)
        if progress:
            progress("request")
            # The host can pump messages (including stop) while updating.
            source.check()
        before = monotonic()
        try:
            reply = propose(dict(goal=goal, target=obs.target, png=obs.png,
                                 history=history.copy(), note=obs.note, feedback=feedback))
        finally:
            entry['proposal_ms'] = elapsed(before)
        source.check()
        require(monotonic() - obs.captured < 35, 'expired_observation')
        require(monotonic() - start < 100, 'time_budget')
        entry['status'] = 'rejected'
        require(type(reply) is dict, 'invalid_response')
        if reply == {'error': 'invalid_action'}:
            feedback = 'Invalid action. Reconsider the current view. No input was sent.'
        else:
            require(set(reply) == {'action'}, 'planner_stopped')
            action = reply['action']
            feedback = policy(action, obs, parcel)
        if feedback:
            # Only one new proposal on fresh evidence, before any input.
            retries += 1
            require(retries <= 1, 'proposal_retry_limit')
            obs = source.observe()
            continue
        kind = action['kind']
        entry['kind'] = kind
        if kind == 'done':
            require(len(history) >= 5, 'insufficient_actions')
            if progress:
                progress("done")
            source.check()
            entry['status'] = 'verified'
            return obs.note
        if kind == 'click':
            entry['point'] = [action['x'], action['y']]
        if kind == 'switch':
            entry['destination'] = action['target']
        entry['status'] = 'dispatch_unconfirmed'
        dispatched = monotonic()
        previous = obs
        try:
            obs = source.execute(action, previous)
        finally:
            entry['dispatch_to_frame_ms'] = elapsed(dispatched)
        source.check()
        if kind == 'click':
            require(obs.target == 'browser' and obs.state['trusted'] is True
                    and obs.revision == previous.revision + 1 and obs.png != previous.png,
                    'unverified_navigation')
        elif kind == 'switch':
            require(obs.target == action['target'], 'unverified_switch')
        else:
            require(obs.target == 'notepad' and obs.note == action['text'] and obs.png != previous.png,
                    'unverified_write')
        entry['status'] = 'observed'
        if progress:
            progress(kind)
        history.append(json.dumps(action, ensure_ascii=False, separators=(',', ':')))
    raise Stop('proposal_limit')
