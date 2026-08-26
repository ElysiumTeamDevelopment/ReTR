label start:
    e "First line." # rpyedit-breakpoint
    e "Second line."
    "Narration with marker." # rpyedit-breakpoint
    menu:
        "Choice A": # rpyedit-breakpoint
            jump a
        "Choice B":
            jump b

label a:
    return

label b:
    return
