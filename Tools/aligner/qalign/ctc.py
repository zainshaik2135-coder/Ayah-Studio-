"""
CTC Viterbi forced alignment: known letters -> the frames where each letter is said.
The word separator is folded into blank (log-sum), so a missing or extra separator never forces a
bad path; word boundaries come from which word each letter belongs to.
"""
import numpy as np

from .acoustic import BLANK, TOKEN_ID, WORD

NEG = np.float32(-1e9)
HEARD = 0.1  # a letter whose best frame is below this does not set word timing


def blank_or_space(lp):
    """Log-probs with the separator merged into blank."""
    out = lp.copy()
    out[:, BLANK] = np.logaddexp(lp[:, BLANK], lp[:, WORD])
    return out


def force_align(lp, words, with_score=False, with_letters=False):
    """
    lp: [T, 31] log-probs (separator already merged into blank). words: list of letter strings.
    Returns list of (first_frame, last_frame_exclusive, per-letter best-frame probability array) per word, or None if T is too
    short for the letters. with_score: returns (that list, best path log-probability) instead.
    with_letters: each word's tuple gains a 4th item, [(first_frame, last_frame_exclusive)] per letter.
    """
    tokens, owner = [], []
    for w_i, w in enumerate(words):
        for c in w:
            tokens.append(TOKEN_ID[c])
            owner.append(w_i)
    n_tok = len(tokens)
    t_len = lp.shape[0]
    if n_tok == 0 or t_len == 0:
        return (None, NEG) if with_score else None
    states = [BLANK]
    for tok in tokens:
        states += [tok, BLANK]
    s_len = len(states)
    states = np.array(states)
    min_frames = n_tok + sum(1 for a, b in zip(tokens, tokens[1:]) if a == b)
    if t_len < min_frames:
        return (None, NEG) if with_score else None
    # s -> s+2 allowed when s+2 is a letter different from s
    skip_ok = np.zeros(s_len, dtype=bool)
    skip_ok[2:] = (states[2:] != BLANK) & (states[2:] != states[:-2])
    emit = lp[:, states]  # [T, S]
    alpha = np.full(s_len, NEG, dtype=np.float32)
    alpha[0] = emit[0, 0]
    alpha[1] = emit[0, 1]
    back = np.zeros((t_len, s_len), dtype=np.int8)  # 0 stay, 1 from s-1, 2 from s-2
    for t in range(1, t_len):
        stay = alpha
        one = np.concatenate([[NEG], alpha[:-1]])
        two = np.where(skip_ok, np.concatenate([[NEG, NEG], alpha[:-2]]), NEG)
        stack = np.stack([stay, one, two])
        choice = stack.argmax(axis=0)
        alpha = stack[choice, np.arange(s_len)] + emit[t]
        back[t] = choice
    score = float(max(alpha[s_len - 1], alpha[s_len - 2]))
    s = int(s_len - 1 if alpha[s_len - 1] >= alpha[s_len - 2] else s_len - 2)
    path = np.empty(t_len, dtype=np.int64)
    for t in range(t_len - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])
    n_words = len(words)
    tok_first = np.full(n_tok, -1, dtype=np.int64)
    tok_last = np.full(n_tok, -1, dtype=np.int64)
    best = np.full(n_tok, NEG, dtype=np.float32)  # each letter scored by its best frame
    for t in range(t_len):
        s = path[t]
        if s % 2 == 1:
            k = s // 2
            if tok_first[k] < 0:
                tok_first[k] = t
            tok_last[k] = t + 1
            best[k] = max(best[k], emit[t, s])
    out = []
    owner = np.array(owner)
    for w_i in range(n_words):
        idx = np.nonzero(owner == w_i)[0]
        probs = np.exp(best[idx].astype(np.float64))
        # Timing comes from letters the model actually heard: an unheard letter is parked on
        # whatever frame costs least, possibly far away in a pause.
        heard = idx[probs >= HEARD]
        use = heard if len(heard) else idx
        entry = (int(tok_first[use].min()), int(tok_last[use].max()), probs)
        if with_letters:
            entry += ([(int(tok_first[k]), int(tok_last[k])) for k in idx],)
        out.append(entry)
    return (out, score) if with_score else out
