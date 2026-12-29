# Changelog

Changes that users can notice, newest first. Versions follow [Semantic Versioning](https://semver.org).

## 0.1.0 (29 December 2026)

First release as an installable app.

### Added

- AppImage for any 64-bit Linux and a `.deb` for Ubuntu, Debian and Mint
- Setup guide: shows every download with its size and source, checks the hardware, finds models already on the computer, and suggests new ones
- Choice of the folder where models are saved
- New layout for chat, Overview, Calendar, Inbox, Notes, Scheduled, Models, Apps and Settings
- Auto, which picks a model for each request
- Small programs that models can run for exact sums, in a sealed frame without network access
- Website builder: the model writes the words, and the app does the design with drawings and layouts for the subject
- Charts, diagrams and small interactive widgets inside a reply
- Canvas: documents, sheets, charts and pages open beside the chat, keep their versions, and download as Word, PDF, Markdown, Excel, CSV, PNG or HTML
- Memory: facts you tell it are used in later chats, and you can edit or delete each one
- Voice typing and reading aloud, on your computer
- Picture making, as an optional download
- Add-ons for private search, extra voices and browser control
- Terms and a privacy notice
- Website with a live demo that uses made-up data

### Changed

- Each request is offered only the tools that fit it, which helps small models choose correctly
- Dates and times such as "tomorrow from 3 to 4 pm" are worked out by the app
- Prices, opening hours and phone numbers you give for a website are put back if the model forgets them. Contact details and hours you didn't give are removed
- Closing the app stops the programs it started

### Fixed

- Notes shows the list if a note can't be found. It used to show an error
- Memory saves only what you said. It used to add facts you hadn't given
- A spreadsheet total includes the first row when the model forgets to write a header
- A chart is drawn when the model labels it as plain JSON
- Pictures and videos no longer have your folder paths written inside the file
- A widget with sliders shows its first result before you move one

### Removed

- The scripts for running models on Google Colab

### Known problems

- A word problem that splits an amount unevenly can come out wrong
- Small models draw poor diagrams
- "Write a cold email" may not open a matching skill

## Before 0.1.0

The project ran from source: a llama.cpp model server, a chat page, web search, documents, canvas, voice, pictures, workspace pages, and a marketplace for apps and skills.
