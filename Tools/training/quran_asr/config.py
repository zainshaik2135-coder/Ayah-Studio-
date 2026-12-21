"""YAML config -> attribute access (cfg.train.lr). `--set train.lr=1e-4` overrides any value from the command line."""
import argparse
import types

import yaml


def _wrap(x):
    if isinstance(x, dict):
        return types.SimpleNamespace(**{k: _wrap(v) for k, v in x.items()})
    if isinstance(x, list):
        return [_wrap(v) for v in x]
    return x


def _unwrap(x):
    if isinstance(x, types.SimpleNamespace):
        return {k: _unwrap(v) for k, v in vars(x).items()}
    if isinstance(x, list):
        return [_unwrap(v) for v in x]
    return x


def load(path, overrides=()):
    with open(path, encoding="utf-8") as f:
        raw = yaml.safe_load(f)
    for o in overrides:
        key, value = o.split("=", 1)
        node = raw
        *parents, leaf = key.split(".")
        for p in parents:
            node = node.setdefault(p, {})
        node[leaf] = yaml.safe_load(value)
    return _wrap(raw)


def as_dict(cfg):
    return _unwrap(cfg)


def parser(doc):
    p = argparse.ArgumentParser(description=doc, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--config", required=True)
    p.add_argument("--set", action="append", default=[], metavar="KEY=VALUE", help="override a config value")
    return p
