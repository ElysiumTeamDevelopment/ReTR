label choice_test:
    menu:
        "Go left":
            jump left_path
        "Go right":
            jump right_path
        "Stay here":  # think about it
            jump stay

label left_path:
    "You went left."
    return

label right_path:
    "You went right."
    return

label stay:
    "You stayed."
    return
