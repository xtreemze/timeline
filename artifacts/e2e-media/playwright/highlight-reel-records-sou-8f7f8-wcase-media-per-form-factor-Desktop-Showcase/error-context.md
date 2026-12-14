# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: highlight-reel.spec.ts >> records source-native Lūm showcase media per form factor
- Location: tests/highlight/highlight-reel.spec.ts:763:1

# Error details

```
Error: FFmpeg X11 capture exited with 234
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - link "Skip to Lūm workspace" [ref=e2] [cursor=pointer]:
    - /url: "#workspace"
  - main [ref=e3]:
    - region "Lūm application" [ref=e4]:
      - navigation "Workspace controls" [ref=e5]:
        - group "Primary workspace actions" [ref=e6]:
          - button "Project actions" [active] [ref=e7] [cursor=pointer]:
            - generic [ref=e10]: Project
          - button "Edit timeline" [ref=e11] [cursor=pointer]:
            - generic [ref=e15]: Edit
          - button "Browse timeline" [ref=e16] [cursor=pointer]
        - button "Open occurrence composer" [ref=e22]:
          - generic [aria-hidden] [ref=e23]: ">"
          - generic [ref=e24]: Compose occurrence…
        - group "View controls" [ref=e25]:
          - group "World view controls" [ref=e26]:
            - group "World camera controls" [ref=e27]:
              - group "World zoom" [ref=e28]:
                - button "Zoom out" [ref=e29] [cursor=pointer]
                - slider "World zoom level" [ref=e33]: "4.7"
                - button "Zoom in" [ref=e34] [cursor=pointer]
              - button "Fit to content" [ref=e38] [cursor=pointer]
              - button "Show whole world" [ref=e44] [cursor=pointer]
            - group "Graph layout controls" [ref=e49]:
              - button "Arrange relationships" [ref=e50] [cursor=pointer]
              - button "Settle relationships" [ref=e52] [cursor=pointer]
          - group "Timeline view controls" [ref=e58]:
            - button "Switch to portrait timeline" [ref=e59] [cursor=pointer]
            - button "Enter full screen" [ref=e63] [cursor=pointer]
            - group "Timeline zoom" [ref=e70]:
              - button "Zoom timeline out" [ref=e71] [cursor=pointer]
              - slider "Timeline zoom level" [ref=e75]: "50"
              - button "Zoom timeline in" [ref=e76] [cursor=pointer]
            - generic [ref=e80]: Farthest shows the whole timeline context. The middle centers the focused event with two neighboring events. Closest isolates the focused time window while keeping every event or range that intersects it visible.
            - button "Play slideshow" [ref=e81] [cursor=pointer]
            - generic "Slideshow interval" [ref=e85]:
              - spinbutton "Slideshow interval in seconds" [ref=e87]: "10"
              - generic [aria-hidden] [ref=e88]: s
            - generic [ref=e89]: Slideshow stopped
          - group "Workspace view utilities" [ref=e90]:
            - button "Investigation methodology" [ref=e91] [cursor=pointer]:
              - generic [ref=e95]: Investigate
      - text: Map preview No items yet ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ ＋ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣ · ⌖ ▣
      - region "Timeline presentation" [ref=e96]:
        - region "Timeline presentation with contextual relation graph and place map" [ref=e97]:
          - generic "Interactive timeline":
            - generic "Lūm project" [ref=e98]:
              - generic [ref=e99]:
                - generic [ref=e100]: Project title
                - textbox "Project title" [ref=e101]:
                  - /placeholder: Untitled project
                  - text: Nine classic tales — distributed fictional casebook
              - navigation "Stories" [ref=e102]:
                - button "The Three Little Pigs" [ref=e103] [cursor=pointer]
                - button "Snow White" [ref=e104] [cursor=pointer]
                - button "Cinderella" [ref=e105] [cursor=pointer]
                - button "Little Red Riding Hood" [ref=e106] [cursor=pointer]
                - button "Hansel and Gretel" [ref=e107] [cursor=pointer]
                - button "Jack and the Beanstalk" [ref=e108] [cursor=pointer]
                - button "Rapunzel" [ref=e109] [cursor=pointer]
                - button "The Frog Prince" [ref=e110] [cursor=pointer]
                - button "Rumpelstiltskin" [ref=e111] [cursor=pointer]
              - text: ··
            - paragraph: Tap or click a timeline point or range to select that occurrence. Double-tap or double-click the timeline to zoom at that temporal position. Drag along the time axis to pan with inertia. Scroll or pinch over the timeline for slow pointer-anchored zoom. The timeline View controls run from whole chronology context, through the focused event with two neighboring events, to an isolated focused-event time window that preserves intersecting timeline items. Home fits the currently visible or filtered chronology; Shift+Home fits the full chronology. Selecting an event enters a full focused composition. In focused presentation mode, Left and Right move between events, Up and Down move between photographs, Space or media Play/Pause toggles automatic advance, and Escape or Browser Back returns. Standard gamepads and TV remote D-pads use the same commands. Any manual interaction pauses automatic advance. Press F while the presentation stage has focus to enter or leave full screen; the timeline and relation graph remain visible, with focused detail arranged beside the graph and place context shown when the focused event provides it.
            - group [ref=e112]:
              - generic:
                - generic:
                  - generic: "9"
                  - generic: "7"
                  - generic: "4"
                - generic: JAN
                - generic:
                  - generic "raises" [ref=e113] [cursor=pointer]
                  - generic "sendsForth" [ref=e114] [cursor=pointer]
                  - generic "sells" [ref=e115] [cursor=pointer]
                  - generic "acquires" [ref=e116] [cursor=pointer]
                  - generic "sells" [ref=e117] [cursor=pointer]
                  - generic "acquires" [ref=e118] [cursor=pointer]
                  - generic "sells" [ref=e119] [cursor=pointer]
                  - generic "acquires" [ref=e120] [cursor=pointer]
                  - generic "builds" [ref=e121] [cursor=pointer]
                  - generic "builds" [ref=e122] [cursor=pointer]
                  - generic "builds" [ref=e123] [cursor=pointer]
                  - generic "attacks" [ref=e124] [cursor=pointer]
                  - generic "joins" [ref=e125] [cursor=pointer]
                  - generic "attacks" [ref=e126] [cursor=pointer]
                  - generic "joins" [ref=e127] [cursor=pointer]
                  - generic "joins" [ref=e128] [cursor=pointer]
                  - generic "besieges" [ref=e129] [cursor=pointer]
                  - generic "climbs" [ref=e130] [cursor=pointer]
                  - generic "enters" [ref=e131] [cursor=pointer]
                  - generic "occupies" [ref=e132] [cursor=pointer]
                - button "The three pigs grow up together, Jan 1, 974 → Mar 31, 976" [ref=e133] [cursor=pointer]:
                  - generic [ref=e141]:
                    - strong [ref=e142]: The three pigs grow up together
                    - generic [ref=e143]: Jan 1, 974 → Mar 31, 976
                - button "The three pigs grow up together · Jan 1, 974 → Mar 31, 976" [ref=e144] [cursor=pointer]
                - button "Select and expand cluster of 15 timeline occurrences" [ref=e145] [cursor=pointer]:
                  - generic [ref=e146]:
                    - generic "Third Pig acquires bricks and mortar" [ref=e147]
                    - generic [aria-hidden] [ref=e152]: "+14"
                  - generic [ref=e153]:
                    - strong [ref=e154]: 15 occurrences
                    - generic [ref=e155]: Nearby · select and expand
            - list "Chronological timeline navigation" [ref=e156]:
              - listitem [ref=e157]:
                - button "Jan 1, 974 to Mar 31, 976 · The three pigs grow up together · Background / Condition · at Mother Pig's Cottage" [ref=e158]
              - listitem [ref=e159]:
                - button "Apr 1, 976, 08:00 · The pigs leave home · Movement / Transition · at Mother Pig's Cottage" [ref=e160]
              - listitem [ref=e161]:
                - button "Apr 2, 976, 09:00 · First Pig acquires straw · Decision / Choice · at Straw Seller's Field" [ref=e162]
              - listitem [ref=e163]:
                - button "Apr 3, 976, 11:30 · Second Pig acquires sticks · Decision / Choice · at Straw Seller's Field" [ref=e164]
              - listitem [ref=e165]:
                - button "Apr 4, 976, 14:30 · Third Pig acquires bricks and mortar · Decision / Choice · at Pigwood Mason's Yard" [ref=e166]
              - listitem [ref=e167]:
                - button "Apr 5, 976, 08:00 to Apr 17, 976, 18:00 · Third Pig builds the brick house · Creation / Preparation · at Brick House Hill" [ref=e168]
              - listitem [ref=e169]:
                - button "Apr 6, 976, 12:00 · First Pig builds a straw house · Creation / Preparation · at Straw House Meadow" [ref=e170]
              - listitem [ref=e171]:
                - button "Apr 9, 976, 17:00 · Second Pig builds a stick house · Creation / Preparation · at Brick House Hill" [ref=e172]
              - listitem [ref=e173]:
                - button "Apr 20, 976, 08:00 · Wolf blows down the straw house · Conflict / Threat · at Pigwood Pursuit Corridor" [ref=e174]
              - listitem [ref=e175]:
                - button "Apr 20, 976, 08:30 · First Pig flees to the stick house · Movement / Transition · at Pigwood Escape Path" [ref=e176]
              - listitem [ref=e177]:
                - button "Apr 23, 976, 09:00 · Wolf blows down the stick house · Conflict / Threat · at Pigwood Escape Path" [ref=e178]
              - listitem [ref=e179]:
                - button "Apr 23, 976, 09:30 · First and Second Pig flee to the brick house · Movement / Transition · at Brick House Approach" [ref=e180]
              - listitem [ref=e181]:
                - button "Apr 27, 976, 11:00 to Apr 28, 976, 09:00 · The brick house withstands the wolf · Conflict / Threat · at Pigwood Pursuit Corridor" [ref=e182]
              - listitem [ref=e183]:
                - button "Apr 29, 976, 16:00 · Wolf climbs onto the brick-house roof · Decision / Choice · at Brick House Hill" [ref=e184]
              - listitem [ref=e185]:
                - button "Apr 29, 976, 16:30 · Wolf tries the chimney · Conflict / Threat · at Brick House Hill" [ref=e186]
              - listitem [ref=e187]:
                - button "Apr 30, 976, 08:00 · The wolf is defeated and the pigs are safe · State Change / Transformation · at Pigwood Pursuit Corridor" [ref=e188]
              - listitem [ref=e189]:
                - button "Jan 1, 981 · Snow White is born · State Change / Transformation · at Castle Great Hall" [ref=e190]
              - listitem [ref=e191]:
                - button "Jan 2, 981 to Apr 2, 988 · Snow White grows up at the castle · Background / Condition · at Snow White Threat Corridor" [ref=e192]
              - listitem [ref=e193]:
                - button "Apr 3, 988, 08:20 · The mirror names Snow White the fairest · Discovery / Information · at Snow White Threat Corridor" [ref=e194]
              - listitem [ref=e195]:
                - button "Apr 5, 988, 09:00 · The Queen orders the huntsman to kill Snow White · Conflict / Threat · at Castle Great Hall" [ref=e196]
              - listitem [ref=e197]:
                - button "Apr 7, 988, 10:00 · The huntsman spares Snow White · Decision / Choice · at Castle Great Hall" [ref=e198]
              - listitem [ref=e199]:
                - button "Apr 8, 988, 11:30 · Snow White flees deeper into the forest · Movement / Transition · at Deep Forest" [ref=e200]
              - listitem [ref=e201]:
                - button "Apr 10, 988, 16:00 · Snow White finds the dwarfs' cottage · Discovery / Information · at Snow White Threat Corridor" [ref=e202]
              - listitem [ref=e203]:
                - button "Apr 10, 988, 19:00 to May 4, 988, 07:00 · The seven dwarfs shelter Snow White · Relationship / Social · at Seven Dwarfs' Cottage" [ref=e204]
              - listitem [ref=e205]:
                - button "Apr 14, 988, 08:00 · The Queen learns Snow White survives · Discovery / Information · at Castle Great Hall" [ref=e206]
              - listitem [ref=e207]:
                - button "Apr 18, 988, 09:00 to May 4, 988, 11:00 · The Queen makes disguised attempts · Conflict / Threat · at Queen's Workshop" [ref=e208]
              - listitem [ref=e209]:
                - button "Apr 18, 988, 10:15 · Disguised Queen tightens enchanted laces · Conflict / Threat · at Seven Dwarfs' Cottage" [ref=e210]
              - listitem [ref=e211]:
                - button "Apr 18, 988, 18:00 · Dwarfs loosen the laces and revive Snow White · Relationship / Social · at Seven Dwarfs' Cottage" [ref=e212]
              - listitem [ref=e213]:
                - button "Apr 25, 988, 14:00 · Disguised Queen uses a poisoned comb · Conflict / Threat · at Seven Dwarfs' Cottage" [ref=e214]
              - listitem [ref=e215]:
                - button "Apr 25, 988, 20:00 · Dwarfs remove the comb and revive Snow White again · Relationship / Social · at Seven Dwarfs' Cottage" [ref=e216]
              - listitem [ref=e217]:
                - button "May 2, 988, 15:00 · Queen prepares the poisoned apple · Creation / Preparation · at Queen's Workshop" [ref=e218]
              - listitem [ref=e219]:
                - button "May 4, 988, 11:30 · Snow White bites the poisoned apple · State Change / Transformation · at Seven Dwarfs' Cottage" [ref=e220]
              - listitem [ref=e221]:
                - button "May 5, 988, 18:00 to May 14, 988, 09:30 · The dwarfs keep vigil beside a glass coffin · Relationship / Social · at Glass Coffin Clearing" [ref=e222]
              - listitem [ref=e223]:
                - button "May 14, 988, 09:00 · Prince encounters the glass coffin · Discovery / Information · at Glass Coffin Clearing" [ref=e224]
              - listitem [ref=e225]:
                - button "May 14, 988, 10:00 · Snow White revives · State Change / Transformation · at Glass Coffin Clearing" [ref=e226]
              - listitem [ref=e227]:
                - button "May 22, 988, 12:00 · Snow White's story reaches its wedding resolution · Relationship / Social · at Queen's Castle" [ref=e228]
              - listitem [ref=e229]:
                - button "Jan 1, 997 · Cinderella's mother dies · State Change / Transformation · at Cinderella's House" [ref=e230]
              - listitem [ref=e231]:
                - button "Jun 1, 997 · Cinderella's father remarries and the stepfamily joins the household · Relationship / Social · at Cinderella's House" [ref=e232]
              - listitem [ref=e233]:
                - button "Jun 2, 997 to Apr 10, 1000 · Cinderella lives under her stepfamily's control · Background / Condition · at Cinderella's House" [ref=e234]
              - listitem [ref=e235]:
                - button "Apr 11, 1000, 09:00 · The royal ball invitation arrives · Discovery / Information · at Cinderella's House" [ref=e236]
              - listitem [ref=e237]:
                - button "Apr 16, 1000, 16:00 · Cinderella is prevented from attending · Conflict / Threat · at Garden and Pumpkin Patch" [ref=e238]
              - listitem [ref=e239]:
                - button "Apr 17, 1000, 08:00 · Stepmother adds impossible chores before departure · Conflict / Threat · at Cinderella's House" [ref=e240]
              - listitem [ref=e241]:
                - button "Apr 22, 1000, 18:00 · The fairy godmother transforms Cinderella's circumstances · State Change / Transformation · at Garden and Pumpkin Patch" [ref=e242]
              - listitem [ref=e243]:
                - button "Apr 22, 1000, 18:20 · Pumpkin and animals are transformed into transport · Creation / Preparation · at Garden and Pumpkin Patch" [ref=e244]
              - listitem [ref=e245]:
                - button "Apr 26, 1000, 20:00 to Apr 26, 1000, 23:40 · Cinderella attends the royal ball · Relationship / Social · at Royal Ballroom" [ref=e246]
              - listitem [ref=e247]:
                - button "Apr 26, 1000, 21:00 · Prince dances with the unknown guest · Relationship / Social · at Royal Ballroom" [ref=e248]
              - listitem [ref=e249]:
                - button "Apr 26, 1000, 23:45 · Cinderella leaves the first ball before midnight · Movement / Transition · at Garden and Pumpkin Patch" [ref=e250]
              - listitem [ref=e251]:
                - button "May 6, 1000, 20:00 to May 6, 1000, 23:55 · Cinderella returns to the palace · Relationship / Social · at Royal Ballroom" [ref=e252]
              - listitem [ref=e253]:
                - button "May 6, 1000, 23:57 · Midnight warning triggers Cinderella's hurried flight · Movement / Transition · at Royal Palace Steps" [ref=e254]
              - listitem [ref=e255]:
                - button "May 7, 1000, 00:02 · Cinderella loses a glass slipper at midnight · State Change / Transformation · at Royal Carriage Road" [ref=e256]
              - listitem [ref=e257]:
                - button "May 9, 1000, 08:00 to May 19, 1000, 14:00 · The prince searches for the slipper's owner · Discovery / Information · at Ashenvale Village Search Route" [ref=e258]
              - listitem [ref=e259]:
                - button "May 20, 1000, 14:30 · Stepsisters attempt the slipper test · Discovery / Information · at Cinderella's House" [ref=e260]
              - listitem [ref=e261]:
                - button "May 20, 1000, 15:00 · Cinderella asks to try the slipper · Decision / Choice · at Cinderella's House" [ref=e262]
              - listitem [ref=e263]:
                - button "May 20, 1000, 15:10 · The slipper fits Cinderella · Discovery / Information · at Cinderella's House" [ref=e264]
              - listitem [ref=e265]:
                - button "Jun 2, 1000, 14:00 · Cinderella and the prince marry · Relationship / Social · at Royal Palace" [ref=e266]
              - listitem [ref=e267]:
                - button "Mar 1, 1012, 08:00 · Red's Mother instructs Little Red Riding Hood · Relationship / Social · at Red's Home" [ref=e268]
              - listitem [ref=e269]:
                - button "Mar 3, 1012, 09:30 · Little Red Riding Hood meets Wolf · Discovery / Information · at Northwood Forest Path" [ref=e270]
              - listitem [ref=e271]:
                - button "Mar 5, 1012, 10:00 to Mar 7, 1012, 10:30 · Wolf deceives Little Red Riding Hood · Deception / Manipulation · at Northwood Flower Meadow" [ref=e272]
              - listitem [ref=e273]:
                - button "Mar 7, 1012, 11:00 · Wolf attacks Grandmother · Conflict / Threat · at Grandmother's Cottage" [ref=e274]
              - listitem [ref=e275]:
                - button "Mar 9, 1012, 12:00 · Little Red Riding Hood visits Grandmother · Movement / Transition · at Grandmother's Cottage" [ref=e276]
              - listitem [ref=e277]:
                - button "Mar 11, 1012, 12:30 · Little Red Riding Hood questions Wolf · Discovery / Information · at Cottage Bedroom" [ref=e278]
              - listitem [ref=e279]:
                - button "Mar 13, 1012, 13:00 to Mar 15, 1012, 13:45 · Wolf attacks Little Red Riding Hood · Conflict / Threat · at Cottage Bedroom" [ref=e280]
              - listitem [ref=e281]:
                - button "Mar 15, 1012, 14:00 · Woodcutter confronts Wolf · Conflict / Threat · at Woodcutter's Clearing" [ref=e282]
              - listitem [ref=e283]:
                - button "Mar 17, 1012, 15:00 · Woodcutter frees Grandmother · State Change / Transformation · at Grandmother's Cottage" [ref=e284]
              - listitem [ref=e285]:
                - button "Mar 19, 1012, 16:00 · Little Red Riding Hood thanks Woodcutter · Relationship / Social · at Red's Home" [ref=e286]
              - listitem [ref=e287]:
                - button "Sep 2, 1027, 07:30 · Stepmother pressures Father · Conflict / Threat · at Deepwood Family Cottage" [ref=e288]
              - listitem [ref=e289]:
                - button "Sep 4, 1027, 08:15 · Hansel reassures Gretel · Relationship / Social · at White Stone Trail" [ref=e290]
              - listitem [ref=e291]:
                - button "Sep 6, 1027, 09:00 · Father leads Hansel into Deepwood · Movement / Transition · at Deepwood Crossing" [ref=e292]
              - listitem [ref=e293]:
                - button "Sep 8, 1027, 10:00 to Sep 10, 1027, 11:00 · Hansel guides Gretel through the forest · Movement / Transition · at Deepwood Interior" [ref=e294]
              - listitem [ref=e295]:
                - button "Sep 10, 1027, 11:30 · Gretel meets Witch · Deception / Manipulation · at Sugar House Clearing" [ref=e296]
              - listitem [ref=e297]:
                - button "Sep 12, 1027, 12:30 to Sep 19, 1027, 15:00 · Witch imprisons Hansel · Conflict / Threat · at Sugar House Clearing" [ref=e298]
              - listitem [ref=e299]:
                - button "Sep 14, 1027, 13:00 · Witch orders Gretel · Conflict / Threat · at Witch's Kitchen" [ref=e300]
              - listitem [ref=e301]:
                - button "Sep 16, 1027, 14:00 · Gretel tricks Witch · Deception / Manipulation · at Witch's Kitchen" [ref=e302]
              - listitem [ref=e303]:
                - button "Sep 19, 1027, 15:00 · Gretel frees Hansel · State Change / Transformation · at Sugar House Clearing" [ref=e304]
              - listitem [ref=e305]:
                - button "Sep 22, 1027, 17:00 · Hansel reunites with Father · Relationship / Social · at Deepwood Family Cottage" [ref=e306]
              - listitem [ref=e307]:
                - button "May 1, 1043, 07:00 · Jack's Mother instructs Jack · Promise / Obligation · at Highmeadow Farm Cottage" [ref=e308]
              - listitem [ref=e309]:
                - button "May 3, 1043, 09:00 · Jack trades with Bean Merchant · Exchange / Bargain · at Highmeadow Village Market" [ref=e310]
              - listitem [ref=e311]:
                - button "May 5, 1043, 18:00 · Jack's Mother scolds Jack · Conflict / Threat · at Highmeadow Farm Cottage" [ref=e312]
              - listitem [ref=e313]:
                - button "May 7, 1043, 07:30 · Jack climbs Beanstalk · Movement / Transition · at Beanstalk Ascent" [ref=e314]
              - listitem [ref=e315]:
                - button "May 9, 1043, 10:00 · Giant's Wife shelters Jack · Relationship / Social · at Sky Castle Hall" [ref=e316]
              - listitem [ref=e317]:
                - button "May 11, 1043, 11:00 to May 13, 1043, 11:45 · Jack watches Castle Giant · Discovery / Information · at Sky Castle Hall" [ref=e318]
              - listitem [ref=e319]:
                - button "May 13, 1043, 12:00 · Jack steals from Castle Giant · Conflict / Threat · at Sky Castle Hall" [ref=e320]
              - listitem [ref=e321]:
                - button "May 15, 1043, 13:00 · Jack seizes Golden Goose · Conflict / Threat · at Sky Castle Hall" [ref=e322]
              - listitem [ref=e323]:
                - button "May 18, 1043, 14:00 to May 21, 1043, 15:45 · Castle Giant chases Jack · Conflict / Threat · at Sky Castle Yard" [ref=e324]
              - listitem [ref=e325]:
                - button "May 21, 1043, 16:00 · Jack cuts Beanstalk · State Change / Transformation · at Moonlit Bean Field" [ref=e326]
              - listitem [ref=e327]:
                - button "Jun 1, 1061, 07:30 · Mother Gothel takes Rapunzel · State Change / Transformation · at Briarvale Walled Garden" [ref=e328]
              - listitem [ref=e329]:
                - button "Jun 3, 1061, 08:00 to Jun 16, 1061, 13:45 · Mother Gothel raises Rapunzel · Relationship / Social · at Gothel's Briarvale Cottage" [ref=e330]
              - listitem [ref=e331]:
                - button "Jun 5, 1061, 09:00 to Jun 16, 1061, 14:00 · Mother Gothel confines Rapunzel · Conflict / Threat · at Briarvale Tower Chamber" [ref=e332]
              - listitem [ref=e333]:
                - button "Jun 7, 1061, 10:15 · Rapunzel obeys Mother Gothel · Promise / Obligation · at Briarvale Tower Clearing" [ref=e334]
              - listitem [ref=e335]:
                - button "Jun 9, 1061, 11:00 · Tower Prince hears Rapunzel · Discovery / Information · at Briarvale Tower Clearing" [ref=e336]
              - listitem [ref=e337]:
                - button "Jun 11, 1061, 12:00 to Jun 16, 1061, 13:30 · Tower Prince visits Rapunzel · Relationship / Social · at Briarvale Tower Chamber" [ref=e338]
              - listitem [ref=e339]:
                - button "Jun 13, 1061, 13:30 · Rapunzel trusts Tower Prince · Decision / Choice · at Briarvale Tower Chamber" [ref=e340]
              - listitem [ref=e341]:
                - button "Jun 16, 1061, 14:00 · Mother Gothel banishes Rapunzel · Conflict / Threat · at Briarvale Thornwood" [ref=e342]
              - listitem [ref=e343]:
                - button "Jun 19, 1061, 15:00 · Mother Gothel deceives Tower Prince · Deception / Manipulation · at Briarvale Tower Chamber" [ref=e344]
              - listitem [ref=e345]:
                - button "Jun 23, 1061, 17:00 · Tower Prince reunites with Rapunzel · Relationship / Social · at Briarvale Reunion Valley" [ref=e346]
              - listitem [ref=e347]:
                - button "Sep 4, 1078, 08:00 · King gives Princess a keepsake · Relationship / Social · at Merecourt Palace Garden" [ref=e348]
              - listitem [ref=e349]:
                - button "Sep 6, 1078, 09:15 · Princess drops Golden Ball · State Change / Transformation · at Merecourt Old Well" [ref=e350]
              - listitem [ref=e351]:
                - button "Sep 8, 1078, 10:00 · Frog Prince offers Princess help · Relationship / Social · at Merecourt Old Well" [ref=e352]
              - listitem [ref=e353]:
                - button "Sep 10, 1078, 10:30 to Sep 21, 1078, 15:00 · Princess promises Frog Prince companionship · Promise / Obligation · at Merecourt Old Well" [ref=e354]
              - listitem [ref=e355]:
                - button "Sep 12, 1078, 11:00 · Frog Prince retrieves Golden Ball · State Change / Transformation · at Merecourt Old Well" [ref=e356]
              - listitem [ref=e357]:
                - button "Sep 14, 1078, 12:00 · Princess abandons Frog Prince · Conflict / Threat · at Merecourt Garden Path" [ref=e358]
              - listitem [ref=e359]:
                - button "Sep 16, 1078, 13:00 to Sep 18, 1078, 13:45 · Frog Prince follows Princess · Movement / Transition · at Merecourt Castle Gate" [ref=e360]
              - listitem [ref=e361]:
                - button "Sep 18, 1078, 14:00 · King orders Princess to honor her promise · Promise / Obligation · at Merecourt Banquet Hall" [ref=e362]
              - listitem [ref=e363]:
                - button "Sep 21, 1078, 15:00 · Princess throws Frog Prince · Conflict / Threat · at Merecourt Princess Chamber" [ref=e364]
              - listitem [ref=e365]:
                - button "Sep 25, 1078, 16:30 · Frog Prince escorts Princess · Movement / Transition · at Merecourt Castle Gate" [ref=e366]
              - listitem [ref=e367]:
                - button "Feb 2, 1096, 07:00 · Her Father boasts to Goldmarsh King · Deception / Manipulation · at Goldmarsh Throne Hall" [ref=e368]
              - listitem [ref=e369]:
                - button "Feb 4, 1096, 08:00 · Goldmarsh King orders Miller's Daughter · Conflict / Threat · at Goldmarsh Spinning Room" [ref=e370]
              - listitem [ref=e371]:
                - button "Feb 6, 1096, 22:00 to Feb 7, 1096, 06:00 · Rumpelstiltskin helps Miller's Daughter · Relationship / Social · at Goldmarsh Spinning Room" [ref=e372]
              - listitem [ref=e373]:
                - button "Feb 8, 1096, 22:30 · Miller's Daughter gives Rumpelstiltskin payment · Exchange / Bargain · at Goldmarsh Spinning Room" [ref=e374]
              - listitem [ref=e375]:
                - button "Feb 10, 1096, 08:30 · Goldmarsh King pressures Miller's Daughter · Conflict / Threat · at Goldmarsh Throne Hall" [ref=e376]
              - listitem [ref=e377]:
                - button "Feb 12, 1096, 23:00 · Rumpelstiltskin bargains with Miller's Daughter · Exchange / Bargain · at Goldmarsh Spinning Room" [ref=e378]
              - listitem [ref=e379]:
                - button "Feb 14, 1096, 23:30 to Feb 24, 1096, 17:00 · Miller's Daughter promises Rumpelstiltskin · Promise / Obligation · at Goldmarsh Spinning Room" [ref=e380]
              - listitem [ref=e381]:
                - button "Feb 17, 1096, 12:00 · Goldmarsh King marries Miller's Daughter · Relationship / Social · at Goldmarsh Palace" [ref=e382]
              - listitem [ref=e383]:
                - button "Feb 20, 1096, 14:00 · Rumpelstiltskin claims Royal Child · Conflict / Threat · at Goldmarsh Royal Nursery" [ref=e384]
              - listitem [ref=e385]:
                - button "Feb 24, 1096, 17:00 · Miller's Daughter identifies Rumpelstiltskin · Discovery / Information · at Goldmarsh Name Clearing" [ref=e386]
          - region "Persistent temporal relation graph" [ref=e387]:
            - generic [ref=e388]:
              - generic [ref=e389]: All time
              - generic [ref=e390]: 0 relations in window
              - paragraph [ref=e391]: "Touch: drag empty graph space to pan, pinch to zoom, double tap to zoom in, and long press then drag a node to reposition it. Keyboard: arrow keys pan, plus and minus zoom, and Home recenters the graph."
              - application "Node and edge graph synchronized to the visible timeline window" [ref=e392]:
                - status [ref=e394]: "World view: 8 places, 21 relationships, 13 entities visible. No selection."
                - navigation "World objects" [ref=e395]:
                  - heading "Places (8)" [level=2] [ref=e396]
                  - list [ref=e397]:
                    - listitem:
                      - button "Brick House Hill" [ref=e398]
                    - listitem:
                      - button "Brick House Approach" [ref=e399]
                    - listitem:
                      - button "Mother Pig's Cottage" [ref=e400]
                    - listitem:
                      - button "Pigwood Escape Path" [ref=e401]
                    - listitem:
                      - button "Pigwood Mason's Yard" [ref=e402]
                    - listitem:
                      - button "Pigwood Pursuit Corridor" [ref=e403]
                    - listitem:
                      - button "Straw House Meadow" [ref=e404]
                    - listitem:
                      - button "Straw Seller's Field" [ref=e405]
                  - heading "Relationships (21)" [level=2] [ref=e406]
                  - list [ref=e407]:
                    - listitem:
                      - 'button "sells: Pigwood Material Sellers → Third Pig" [ref=e408]'
                    - listitem:
                      - 'button "acquires: Third Pig → Brick and Mortar Load" [ref=e409]'
                    - listitem:
                      - 'button "sells: Pigwood Material Sellers → Second Pig" [ref=e410]'
                    - listitem:
                      - 'button "acquires: Second Pig → Stick Bundle" [ref=e411]'
                    - listitem:
                      - 'button "sells: Pigwood Material Sellers → First Pig" [ref=e412]'
                    - listitem:
                      - 'button "acquires: First Pig → Straw Bundle" [ref=e413]'
                    - listitem:
                      - 'button "builds: Third Pig → Brick House" [ref=e414]'
                    - listitem:
                      - 'button "besieges: Big Bad Wolf → Brick House" [ref=e415]'
                    - listitem:
                      - 'button "raises: Mother Pig → The Three Pig Brothers" [ref=e416]'
                    - listitem:
                      - 'button "enters: Big Bad Wolf → Brick House" [ref=e417]'
                    - listitem:
                      - 'button "sendsForth: Mother Pig → The Three Pig Brothers" [ref=e418]'
                    - listitem:
                      - 'button "occupies: The Three Pig Brothers → Brick House" [ref=e419]'
                    - listitem:
                      - 'button "builds: Second Pig → Stick House" [ref=e420]'
                    - listitem:
                      - 'button "builds: First Pig → Straw House" [ref=e421]'
                    - listitem:
                      - 'button "climbs: Big Bad Wolf → Brick House" [ref=e422]'
                    - listitem:
                      - 'button "attacks: Big Bad Wolf → Stick House" [ref=e423]'
                    - listitem:
                      - 'button "attacks: Big Bad Wolf → Straw House" [ref=e424]'
                    - listitem:
                      - 'button "joins: Second Pig → Third Pig" [ref=e425]'
                    - listitem:
                      - 'button "joins: First Pig → Second Pig" [ref=e426]'
                    - listitem:
                      - 'button "joins: First Pig → Third Pig" [ref=e427]'
                    - listitem:
                      - 'button "pursues: Big Bad Wolf → The Three Pig Brothers" [ref=e428]'
                  - heading "Entities (13)" [level=2] [ref=e429]
                  - list [ref=e430]:
                    - listitem:
                      - button "Brick House · pigs-acquire-bricks · pigs-acquire-sticks · pigs-brick-build · pigs-brick-siege · pigs-childhood · pigs-chimney · pigs-leave-home · pigs-safe · pigs-stick-house · pigs-two-flee · pigs-wolf-roof · pigs-wolf-sticks" [ref=e431]
                    - listitem:
                      - button "Brick and Mortar Load · pigs-acquire-bricks" [ref=e432]
                    - listitem:
                      - button "The Three Pig Brothers · pigs-brick-siege · pigs-childhood · pigs-leave-home · pigs-safe · pigs-wolf-straw" [ref=e433]
                    - listitem:
                      - button "First Pig · pigs-acquire-sticks · pigs-acquire-straw · pigs-first-flees · pigs-leave-home · pigs-straw-house · pigs-two-flee · pigs-wolf-sticks · pigs-wolf-straw" [ref=e434]
                    - listitem:
                      - button "Pigwood Material Sellers · pigs-acquire-bricks · pigs-acquire-sticks · pigs-acquire-straw" [ref=e435]
                    - listitem:
                      - button "Mother Pig · pigs-childhood · pigs-leave-home" [ref=e436]
                    - listitem:
                      - button "Second Pig · pigs-acquire-sticks · pigs-first-flees · pigs-stick-house · pigs-two-flee · pigs-wolf-sticks · pigs-wolf-straw" [ref=e437]
                    - listitem:
                      - button "Stick Bundle · pigs-acquire-sticks" [ref=e438]
                    - listitem:
                      - button "Stick House · pigs-first-flees · pigs-stick-house · pigs-two-flee · pigs-wolf-sticks" [ref=e439]
                    - listitem:
                      - button "Straw Bundle · pigs-acquire-sticks · pigs-acquire-straw" [ref=e440]
                    - listitem:
                      - button "Straw House · pigs-acquire-straw · pigs-first-flees · pigs-leave-home · pigs-safe · pigs-straw-house · pigs-wolf-straw" [ref=e441]
                    - listitem:
                      - button "Third Pig · pigs-acquire-bricks · pigs-acquire-sticks · pigs-brick-build · pigs-childhood · pigs-chimney · pigs-leave-home · pigs-safe · pigs-stick-house · pigs-two-flee · pigs-wolf-sticks · pigs-wolf-straw" [ref=e442]
                    - listitem:
                      - button "Big Bad Wolf · pigs-brick-siege · pigs-chimney · pigs-first-flees · pigs-safe · pigs-two-flee · pigs-wolf-roof · pigs-wolf-sticks · pigs-wolf-straw" [ref=e443]
  - status
```

# Test source

```ts
  339 |   if (geometry.innerWidth !== captureSize.width || geometry.innerHeight !== captureSize.height) {
  340 |     throw new Error(
  341 |       `Showcase viewport is ${String(geometry.innerWidth)}x${String(geometry.innerHeight)}; expected ${String(captureSize.width)}x${String(captureSize.height)}`,
  342 |     );
  343 |   }
  344 |   if (
  345 |     geometry.x < 0 ||
  346 |     geometry.y < 0 ||
  347 |     geometry.x + geometry.width > geometry.displayWidth ||
  348 |     geometry.y + geometry.height > geometry.displayHeight
  349 |   ) {
  350 |     throw new Error(
  351 |       `Showcase X11 capture region ${String(geometry.x)},${String(geometry.y)} ${String(geometry.width)}x${String(geometry.height)} exceeds physical ${String(geometry.displayWidth)}x${String(geometry.displayHeight)} display`,
  352 |     );
  353 |   }
  354 |   return geometry;
  355 | }
  356 | 
  357 | async function startBrowserFrameClock(page: Page) {
  358 |   await page.evaluate(() => {
  359 |     const state = {
  360 |       active: true,
  361 |       timestamps: [] as number[],
  362 |       frameId: 0,
  363 |     };
  364 |     Reflect.set(globalThis, "__lumShowcaseFrameClock", state);
  365 |     const tick = (timestamp: number) => {
  366 |       if (!state.active) return;
  367 |       state.timestamps.push(timestamp);
  368 |       state.frameId = requestAnimationFrame(tick);
  369 |     };
  370 |     state.frameId = requestAnimationFrame(tick);
  371 |   });
  372 | }
  373 | 
  374 | async function stopBrowserFrameClock(page: Page) {
  375 |   return page.evaluate(() => {
  376 |     const state = Reflect.get(globalThis, "__lumShowcaseFrameClock") as
  377 |       | { active: boolean; timestamps: number[]; frameId: number }
  378 |       | undefined;
  379 |     if (!state) return [];
  380 |     state.active = false;
  381 |     if (state.frameId) cancelAnimationFrame(state.frameId);
  382 |     Reflect.deleteProperty(globalThis, "__lumShowcaseFrameClock");
  383 |     return state.timestamps;
  384 |   });
  385 | }
  386 | 
  387 | async function startX11Capture(videoPath: string, geometry: CaptureGeometry) {
  388 |   const display = process.env.DISPLAY;
  389 |   if (!display) throw new Error("DISPLAY is required for 60 fps X11 showcase capture");
  390 | 
  391 |   const args = [
  392 |     "-y",
  393 |     "-hide_banner",
  394 |     "-loglevel",
  395 |     "warning",
  396 |     "-f",
  397 |     "x11grab",
  398 |     "-framerate",
  399 |     String(CAPTURE_FPS),
  400 |     "-video_size",
  401 |     `${String(geometry.width)}x${String(geometry.height)}`,
  402 |     "-draw_mouse",
  403 |     "0",
  404 |     "-i",
  405 |     `${display}+${String(geometry.x)},${String(geometry.y)}`,
  406 |     "-an",
  407 |     "-c:v",
  408 |     "libx264",
  409 |     "-preset",
  410 |     "ultrafast",
  411 |     "-tune",
  412 |     "zerolatency",
  413 |     "-threads",
  414 |     "2",
  415 |     "-crf",
  416 |     "18",
  417 |     "-pix_fmt",
  418 |     "yuv420p",
  419 |     "-enc_time_base",
  420 |     "demux",
  421 |     "-fps_mode",
  422 |     "passthrough",
  423 |     videoPath,
  424 |   ];
  425 | 
  426 |   const child = spawn(FFMPEG, args, {
  427 |     stdio: ["pipe", "ignore", "inherit"],
  428 |     env: process.env,
  429 |   });
  430 |   await new Promise<void>((resolve, reject) => {
  431 |     child.once("spawn", resolve);
  432 |     child.once("error", reject);
  433 |   });
  434 | 
  435 |   const exit = new Promise<void>((resolve, reject) => {
  436 |     child.once("error", reject);
  437 |     child.once("exit", (code, signal) => {
  438 |       if (code === 0) return resolve();
> 439 |       reject(new Error(`FFmpeg X11 capture exited with ${String(code ?? signal)}`));
      |              ^ Error: FFmpeg X11 capture exited with 234
  440 |     });
  441 |   });
  442 | 
  443 |   return {
  444 |     async stop() {
  445 |       if (child.exitCode !== null) return exit;
  446 |       child.stdin.write("q\n");
  447 |       child.stdin.end();
  448 |       return exit;
  449 |     },
  450 |   };
  451 | }
  452 | 
  453 | async function persistMeasuredCapture(
  454 |   videoPath: string,
  455 |   browserTimestamps: number[],
  456 |   geometry: CaptureGeometry,
  457 | ) {
  458 |   const timestamps = await probeFrameTimestamps(videoPath);
  459 |   const captured = measureTimestamps(timestamps, 1, "Showcase raw X11 Matroska");
  460 |   if (captured.fps < MIN_CAPTURE_FPS || captured.fps > MAX_CAPTURE_FPS) {
  461 |     throw new Error(
  462 |       `Showcase raw X11 Matroska decoded ${String(captured.frames)} actual frames across ${captured.durationSeconds.toFixed(3)}s (${captured.fps.toFixed(2)} fps); expected native ${MIN_CAPTURE_FPS.toFixed(2)}-${MAX_CAPTURE_FPS.toFixed(2)} fps before publication encoding.`,
  463 |     );
  464 |   }
  465 |   if (captured.pacedIntervalRatio < MIN_PACED_INTERVAL_RATIO) {
  466 |     throw new Error(
  467 |       `Showcase raw X11 Matroska has only ${(captured.pacedIntervalRatio * 100).toFixed(1)}% of frame intervals in the native ${String(MIN_PACED_INTERVAL_SECONDS * 1000)}-${String(MAX_PACED_INTERVAL_SECONDS * 1000)} ms pacing window; expected at least ${String(MIN_PACED_INTERVAL_RATIO * 100)}%.`,
  468 |     );
  469 |   }
  470 | 
  471 |   const dedupedBrowserTimestamps = dedupeBrowserFrameTimestamps(browserTimestamps);
  472 |   const browser = measureTimestamps(
  473 |     dedupedBrowserTimestamps,
  474 |     1000,
  475 |     "Showcase browser animation clock",
  476 |   );
  477 |   if (browser.fps < MIN_CAPTURE_FPS) {
  478 |     throw new Error(
  479 |       `Showcase browser scheduled ${String(browser.frames)} animation frames across ${browser.durationSeconds.toFixed(3)}s (${browser.fps.toFixed(2)} fps); expected at least ${MIN_CAPTURE_FPS.toFixed(2)} fps while recording.`,
  480 |     );
  481 |   }
  482 |   if (browser.responsiveIntervalRatio < MIN_PACED_INTERVAL_RATIO) {
  483 |     throw new Error(
  484 |       `Showcase browser animation clock has only ${(browser.responsiveIntervalRatio * 100).toFixed(1)}% of frame intervals at or below ${String(MAX_PACED_INTERVAL_SECONDS * 1000)} ms; expected at least ${String(MIN_PACED_INTERVAL_RATIO * 100)}% so uncapped rendering cannot hide frame stalls.`,
  485 |     );
  486 |   }
  487 | 
  488 |   const stats: CaptureStats = {
  489 |     requestedFps: CAPTURE_FPS,
  490 |     minimumFps: MIN_CAPTURE_FPS,
  491 |     maximumFps: MAX_CAPTURE_FPS,
  492 |     capturedFrames: captured.frames,
  493 |     capturedDurationSeconds: captured.durationSeconds,
  494 |     measuredFps: captured.fps,
  495 |     browserFrames: browser.frames,
  496 |     browserDurationSeconds: browser.durationSeconds,
  497 |     browserFps: browser.fps,
  498 |     capturedMaxIntervalSeconds: captured.maxIntervalSeconds,
  499 |     browserMaxIntervalSeconds: browser.maxIntervalSeconds,
  500 |     capturedPacedIntervalRatio: captured.pacedIntervalRatio,
  501 |     browserPacedIntervalRatio: browser.pacedIntervalRatio,
  502 |     browserResponsiveIntervalRatio: browser.responsiveIntervalRatio,
  503 |     codec: "h264",
  504 |     geometry,
  505 |     timestamps,
  506 |     browserTimestamps: dedupedBrowserTimestamps,
  507 |   };
  508 |   await writeFile(`${videoPath}.frames.json`, JSON.stringify(stats, null, 2));
  509 |   return stats;
  510 | }
  511 | 
  512 | async function touchDrag(target: Locator, deltaX: number, deltaY: number) {
  513 |   const box = await target.boundingBox();
  514 |   if (!box) throw new Error("Touch target has no layout box");
  515 |   const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  516 |   const end = { x: start.x + deltaX, y: start.y + deltaY };
  517 | 
  518 |   await target.dispatchEvent("pointerdown", {
  519 |     pointerId: 51,
  520 |     pointerType: "touch",
  521 |     isPrimary: true,
  522 |     button: 0,
  523 |     buttons: 1,
  524 |     clientX: start.x,
  525 |     clientY: start.y,
  526 |   });
  527 |   await target.page().waitForTimeout(120);
  528 |   await target.dispatchEvent("pointermove", {
  529 |     pointerId: 51,
  530 |     pointerType: "touch",
  531 |     isPrimary: true,
  532 |     button: 0,
  533 |     buttons: 1,
  534 |     clientX: end.x,
  535 |     clientY: end.y,
  536 |   });
  537 |   await target.page().waitForTimeout(180);
  538 |   await target.dispatchEvent("pointerup", {
  539 |     pointerId: 51,
```