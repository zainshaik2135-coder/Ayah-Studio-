"""Stand-in for icefall.utils.torch_autocast (AYS-2.0 vendors only the Zipformer files)."""
import torch


def torch_autocast(device_type="cuda", **kwargs):
    return torch.amp.autocast(device_type=device_type, **kwargs)
