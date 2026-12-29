/* The terms and the privacy notice: one text for the setup guide and Settings. When the meaning changes, raise `version`: everyone is then asked again.
   Drafted without a lawyer. See legal/REVIEW.md before publishing. */
var LEGAL = {
  version: "2", date: "29 December 2026",
  short: [
    ["It's yours to run", "Everything works on your computer. The developer can't see your chats, files, mail or passwords, and can't get them back for you."],
    ["You decide, you're responsible", "You're responsible for what you ask, make, send and approve, and for following the law."],
    ["AI gets things wrong", "Check anything that matters. Don't rely on it for medical, legal, money or safety decisions."],
    ["No guarantee", "It's free and comes as it is. Keep your own copies of anything you can't lose."]],
  terms: [
    ["Who this is between", "These terms are between you and the developer of Locally AI (“the developer”), the person or people who publish the app. By ticking the box and opening the app, you agree to them. If you don't agree, don't use the app; you can delete it at any time. If you use it for an organisation, you confirm that you may accept these terms for it."],
    ["What you may do", "You may install and use the app on your own computers, for personal or work use, at no charge. If the app or a part of it comes with its own licence, that licence decides how you may copy, change or share it, and it comes before these terms for that part."],
    ["What belongs to whom", "What you type, add and make stays yours, as far as the law gives you rights in it. The developer claims no rights in it. The app and its name stay with the developer, and each AI model and program with its own maker. AI output may resemble other people's work, so check before you publish or sell it."],
    ["What you're responsible for", "You're responsible for what you ask, make, publish and send; for the accounts, apps, skills and models you add; and for every action you approve. Don't use the app to break the law, to harm, harass or deceive people, to make sexual content about children or about real people without their consent, or to get into systems you have no permission for."],
    ["AI makes mistakes", "Answers can be wrong, out of date, unfair or offensive, even when they sound certain. The app isn't a professional and gives no professional advice. Don't use it where a mistake could cause injury, serious loss or a decision about someone's rights. Read a message before you send it and an action before you approve it."],
    ["Age", "The app isn't made for children. If you're under 18, use it only if a parent or guardian agrees and is responsible for how you use it."],
    ["Other people's services", "Models, search engines, news sites, mail providers and connected apps belong to others and have their own terms, limits and prices. You need to follow them. The developer doesn't control these services and isn't responsible for them. They can change or stop at any time."],
    ["No warranty", "The app is free and provided “as is” and “as available”. As far as the law allows, the developer gives no warranty of any kind, including that it's fit for a purpose, free of errors, secure, or always available."],
    ["Limit of liability", "As far as the law allows, the developer isn't liable for lost data, lost profit, costs, or indirect or consequential loss from using the app or not being able to use it. Nothing here limits liability that the law doesn't allow to be limited, such as for fraud, or for death or injury caused by negligence."],
    ["Your backups", "The app keeps daily copies of your chats, notes and calendar on the same computer. They don't help if the disk fails or the computer is lost. Keep your own copies somewhere else."],
    ["Changes and ending", "New versions can change the app or these terms. If the terms change in a way that matters, the app shows them and asks you again. You can stop at any time by deleting the app and its folder. The parts about ownership, warranty and liability continue to apply."],
    ["Your legal rights", "If you're a consumer, the law where you live may give you rights that no agreement can take away. These terms don't affect them. If one part turns out not to be valid, the rest still applies."]],
  privacy: [
    ["The short version", "The developer collects nothing: no account, no usage statistics, no crash reports. Your data is on your computer, and you control it."],
    ["What's kept on this computer", "Chats, notes, calendar, scheduled tasks, news, memories, pictures you make, settings and logs, in the app's folder. Mail is read from your provider when you open the inbox, or when a chat or task you started needs it; the short summaries your model makes of it are kept. For connected accounts, the password or sign-in key is saved in a file that only your user account can read. It isn't encrypted, so use a login password and disk encryption if others can get to this computer."],
    ["Who else can see it", "Anyone who can use your user account on this computer, and any other program that runs under it. The services in the list below see what the app sends them, and your internet address, under their own privacy policies."],
    ["Mail and calendar accounts", "If you connect Gmail, another mail account or a calendar, the app uses it only to show, sort, search and draft your mail and events for you, on this computer. It sends a mail or changes an event only when you do that yourself or approve it. None of it is passed to the developer. If you use a connected app on it, the text you use there goes to that service. You can disconnect in Settings, or delete the app password at your provider, at any time."],
    ["Deleting and moving your data", "Delete single chats, notes or memories in the app, or export your chats in Settings under Storage. Deleting the app's folder removes everything the app has kept. Copies you made, and data at connected services, need to be deleted there."]],
  online: [
    ["Installing the app's parts and models", "GitHub and Hugging Face", "Which file you download"],
    ["Web search, and checking facts", "The search engine, and the pages it finds", "Search words taken from your question. Checking facts does this by itself; you can turn it off in Settings, Privacy"],
    ["Setting up an add-on", "GitHub, the Python package site (pypi.org) and Hugging Face", "Which files you download"],
    ["News on the Overview page", "News sites, Google News, GitHub, Hacker News, Hugging Face and others you choose", "Your topics"],
    ["Mail and calendars", "Your own provider", "Your sign-in, and what you read, send or change"],
    ["Connected apps and skills", "The app or site you add", "What the assistant uses it for"],
    ["Spell checking", "Google's dictionary server", "Which language you use, once. Not your text"]]
};
if (typeof module !== "undefined") module.exports = LEGAL;
