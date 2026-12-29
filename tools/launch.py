"""Starts a program that ends by itself if the app that started it is gone (also after a crash): launch.py program arguments…"""
import ctypes
import os
import signal
import sys

parent = os.getppid()
ctypes.CDLL(None).prctl(1, signal.SIGTERM)        # PR_SET_PDEATHSIG
if os.getppid() != parent:                         # the app closed in between
    sys.exit(1)
os.execv(sys.argv[1], sys.argv[1:])
