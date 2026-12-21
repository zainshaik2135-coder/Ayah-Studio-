"""Pure-PyTorch stand-in for the few k2 ops icefall's scaling.py uses (Swoosh activations), so the Zipformer
trains without installing k2. Same formulas as scaling.SwooshLOnnx / SwooshROnnx."""
import torch
import torch.nn.functional as F


def swoosh_l_forward(x):
    return F.softplus(x - 4.0) - 0.08 * x - 0.035


def swoosh_r_forward(x):
    return F.softplus(x - 1.0) - 0.08 * x - 0.313261687


def swoosh_l(x):
    return swoosh_l_forward(x)


def swoosh_r(x):
    return swoosh_r_forward(x)


def swoosh_l_forward_and_deriv(x):
    return swoosh_l_forward(x), torch.sigmoid(x - 4.0) - 0.08


def swoosh_r_forward_and_deriv(x):
    return swoosh_r_forward(x), torch.sigmoid(x - 1.0) - 0.08
