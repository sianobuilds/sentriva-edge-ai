#!/usr/bin/env python3
"""Merge the checked source formats into the manifest consumed by model training."""
import runpy

if __name__ == "__main__":
    runpy.run_module("prepare_dataset", run_name="__main__")
