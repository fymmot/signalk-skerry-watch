#!/usr/bin/env python3
"""Makes title-font.ttf, the wide lettering of Skerry's name, for the store pictures' titles.

    pip install fonttools
    python3 tools/connectiq/make-title-font.py "RobotoFlex[...].ttf"

The variable font is on https://github.com/googlefonts/roboto-flex (SIL Open Font License 1.1).
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

font = TTFont(sys.argv[1])
axes = {axis.axisTag: None for axis in font["fvar"].axes}  # None is the axis's default
font = instancer.instantiateVariableFont(font, {**axes, "wght": 640, "wdth": 125, "opsz": 72})
options = subset.Options()
options.layout_features = ["kern"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=[*range(0x20, 0x7F), 0x2019])
subsetter.subset(font)
for name_id, value in ((1, "Skerry Titles"), (2, "Regular"), (4, "Skerry Titles"), (6, "SkerryTitles")):
    font["name"].setName(value, name_id, 3, 1, 0x409)
font["OS/2"].usWeightClass = 400
font.save(Path(__file__).with_name("title-font.ttf"))
