init python:
    x = "should be ignored"
    y = 'also ignored'
    if True:
        z = "deep ignored"

label start:
    python:
        q = "inside python"
    e "After python."
