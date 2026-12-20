+++
title = "ProPhoto RGB (ROMM)"
aliases = ["/en/colour/prophoto/", "/en/colour/romm/"]
type = "colour"
variant = "en"
ref = "primaries-prophoto"
date = 2026-11-11T21:30:00+08:00
draft = false
gamutNote = "The blue primary has y = 0.0001, close to the x axis in the xy diagram. The matrix is derived from the primaries and D50, with white Y = 1."
transferNote = "ROMM RGB encoding: E′ = 16E for E < 1/512, otherwise E′ = E^(1/1.8); decoding: E = E′/16 for E′ < 1/32, otherwise E = E′^1.8."
sources = [
  { title = "ICC · ROMM RGB", url = "https://registry.color.org/rgb-registry/rommrgb" },
  { title = "Spaulding, Woolfe & Giorgianni: Reference Input/Output Medium Metric RGB Color Encodings (RIMM/ROMM RGB, 2000, PDF)", url = "https://www.imaging.org/common/uploaded%20files/pdfs/Papers/2000/PICS-0-81/1637.pdf" }
]
intro = "ProPhoto RGB is a wide-gamut RGB space with a D50 white point. ROMM RGB is a reference output encoding for print."
+++
