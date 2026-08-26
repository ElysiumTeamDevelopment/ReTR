screen main_menu():
    tag menu
    vbox:
        textbutton _("Start") action Start()
        textbutton "Load" action ShowMenu("load")
        textbutton _("Quit") action Quit()

screen example():
    frame:
        label "Character Name"
        text "Some static text"
        tooltip _("Hover help")
        alt "Accessible label"
        title "Window Title"
        placeholder "Type here"
