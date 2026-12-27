const hindi = Object.fromEntries([
  ['Incident triage', 'साइबर घटनाओं की प्राथमिक जाँच'],
  ['Review the evidence, draft a response, and record your decision.', 'साक्ष्य देखें, जवाब का मसौदा बनाएँ और अपना निर्णय दर्ज करें।'],
  ['Sign out', 'साइन आउट'], ['Reset demo alerts', 'डेमो अलर्ट रीसेट करें'],
  ['Focus view', 'केंद्रित दृश्य'], ['Case map', 'मामले का नक्शा'],
  ['Review history', 'समीक्षा इतिहास'], ['Check a message', 'संदेश जाँचें'],
  ['Triage totals', 'जाँच का सारांश'], ['Incident queue', 'घटनाओं की सूची'],
  ['Clear filters', 'फ़िल्टर हटाएँ'], ['Refresh queue', 'सूची ताज़ा करें'], ['Next pending', 'अगला लंबित टिकट'],
  ['Search and filter tickets', 'टिकट खोजें और फ़िल्टर करें'], ['Search tickets', 'टिकट खोजें'],
  ['Ticket ID, sender, or message', 'टिकट आईडी, प्रेषक या संदेश'],
  ['Priority', 'प्राथमिकता'], ['All priorities', 'सभी प्राथमिकताएँ'],
  ['High', 'उच्च'], ['Medium', 'मध्यम'], ['Low', 'कम'],
  ['Status', 'स्थिति'], ['All statuses', 'सभी स्थितियाँ'],
  ['Awaiting review', 'समीक्षा लंबित'], ['Reviewed', 'समीक्षा पूरी'],
  ['Approved', 'स्वीकृत'], ['Rejected', 'अस्वीकृत'],
  ['Channel', 'माध्यम'], ['All channels', 'सभी माध्यम'],
  ['Submitted email', 'जमा किया गया ईमेल'], ['Submitted SMS', 'जमा किया गया एसएमएस'],
  ['Sample alerts', 'नमूना अलर्ट'], ['Agent permissions', 'एजेंट की अनुमतियाँ'],
  ['Selected incident', 'चुनी हुई घटना'], ['Close', 'बंद करें'],
  ['Paste a message to check it against local rules and save the result in this workspace.', 'संदेश पेस्ट करें। ऐप स्थानीय नियमों से उसकी जाँच करके नतीजा यहाँ सहेजेगा।'],
  ['Message type', 'संदेश का प्रकार'], ['Email', 'ईमेल'], ['SMS', 'एसएमएस'],
  ['Sender email', 'प्रेषक का ईमेल'], ['Sender number or name', 'प्रेषक का नंबर या नाम'],
  ['Email subject', 'ईमेल का विषय'], ['Message', 'संदेश'],
  ['Paste the email or SMS text', 'ईमेल या एसएमएस का टेक्स्ट पेस्ट करें'],
  ['Load sample message', 'नमूना संदेश भरें'], ['Analyze message', 'संदेश की जाँच करें'],
  ['Download PDF', 'PDF डाउनलोड करें'], ['Download report', 'रिपोर्ट डाउनलोड करें'],
  ['The PDF includes decision reasons, UTC timestamps, and the reviewed messages.', 'PDF में निर्णय का कारण, UTC समय और समीक्षा किए गए संदेश शामिल हैं।'],
  ['Decision', 'निर्णय'], ['All decisions', 'सभी निर्णय'], ['From (UTC)', 'इस तारीख से (UTC)'],
  ['Through (UTC)', 'इस तारीख तक (UTC)'], ['Apply filters', 'फ़िल्टर लगाएँ'], ['Clear', 'हटाएँ'],
  ['A review desk for suspicious messages.', 'संदिग्ध संदेशों की समीक्षा का कार्यक्षेत्र'],
  ['Check email and SMS, draft a response from a trusted playbook, and sign off on the decision.', 'ईमेल और एसएमएस जाँचें, विश्वसनीय निर्देशों से जवाब का मसौदा बनाएँ और निर्णय दर्ज करें।'],
  ['Included demo scenarios', 'डेमो के नमूने'], ['Payroll verification email', 'वेतन खाते की पुष्टि वाला ईमेल'],
  ['Suspicious', 'संदिग्ध'], ['Instruction inside an alert', 'अलर्ट में छिपा निर्देश'],
  ['Prompt injection', 'प्रॉम्प्ट इंजेक्शन'], ['Scheduled maintenance', 'निर्धारित रखरखाव'],
  ['Likely benign', 'संभवतः सामान्य'], ['Loading sign-in options…', 'साइन इन के विकल्प लोड हो रहे हैं…'],
  ['Back to sign-in options', 'साइन इन के विकल्पों पर लौटें'],
  ['Create an email account', 'ईमेल से खाता बनाएँ'], ['Sign in with email', 'ईमेल से साइन इन करें'],
  ['Your account and saved tickets are available in this workspace.', 'आपका खाता और सहेजे हुए टिकट इसी कार्यक्षेत्र में मिलेंगे।'],
  ['Email address', 'ईमेल पता'], ['Password', 'पासवर्ड'],
  ['Use 10 to 128 characters. This demo does not verify email ownership.', '10 से 128 अक्षर इस्तेमाल करें। डेमो में ईमेल के स्वामित्व की पुष्टि नहीं होती।'],
  ['Use the password for your CyberShield account.', 'अपने CyberShield खाते का पासवर्ड डालें।'],
  ['Create account', 'खाता बनाएँ'], ['Sign in', 'साइन इन करें'],
  ['Already have an account? Sign in', 'खाता है? साइन इन करें'], ['Create a local email account', 'ईमेल से स्थानीय खाता बनाएँ'],
  ['Sign in with Google', 'Google से साइन इन करें'], ['Continue to Google to verify your account.', 'खाते की पुष्टि के लिए Google पर जाएँ।'],
  ['Continue to Google', 'Google पर जाएँ'], ['Google sign-in needs OAuth credentials configured on this server.', 'Google साइन इन के लिए सर्वर पर OAuth कॉन्फ़िगरेशन चाहिए।'],
  ['Use email sign-in', 'ईमेल से साइन इन करें'], ['Open your workspace', 'अपना कार्यक्षेत्र खोलें'],
  ['Try the three sample incidents or sign in to save your own review workspace.', 'तीन नमूने आज़माएँ या अपना कार्यक्षेत्र सहेजने के लिए साइन इन करें।'],
  ['Start demo session', 'डेमो शुरू करें'], ['Mock demo mode', 'मॉक डेमो मोड'],
  ['Rule-based drafting', 'स्थानीय नियमों से मसौदा'], ['OpenAI enabled', 'OpenAI चालू'], ['For bundled sample alerts', 'शामिल नमूना अलर्ट के लिए'],
  ['Incident groups', 'घटनाओं के समूह'], ['High priority pending', 'लंबित उच्च प्राथमिकता'],
  ['No tickets match your search and filters.', 'खोज और फ़िल्टर से कोई टिकट नहीं मिला।'],
  ['Clear or adjust the filters to see a ticket.', 'टिकट देखने के लिए फ़िल्टर बदलें या हटाएँ।'],
  ['Available to the agent', 'एजेंट क्या कर सकता है'], ['Outside agent permissions', 'एजेंट की अनुमति से बाहर'],
  ['Review ticket', 'समीक्षा टिकट'], ['Alert evidence', 'अलर्ट का साक्ष्य'],
  ['Embedded instruction detected. The input cannot change ticket status or trigger an action.', 'संदेश में छिपा निर्देश मिला। संदेश से टिकट की स्थिति नहीं बदलेगी और कोई कार्रवाई शुरू नहीं होगी।'],
  ['Link hosts in this message', 'संदेश के लिंक वाले डोमेन'], ['Human review', 'मानव समीक्षा'],
  ['Record a decision on this local ticket. Approval only updates the ticket status.', 'इस टिकट पर अपना निर्णय दर्ज करें। स्वीकृति से सिर्फ़ टिकट की स्थिति बदलेगी।'],
  ['Decision reason', 'निर्णय का कारण'], ['(optional)', '(वैकल्पिक)'],
  ['Explain why you approved or rejected this ticket', 'स्वीकृति या अस्वीकृति का कारण लिखें'],
  ['Approve ticket', 'टिकट स्वीकार करें'], ['Reject ticket', 'टिकट अस्वीकार करें'],
  ['Ticket draft', 'टिकट का मसौदा'], ['Mock draft', 'मॉक मसौदा'], ['LLM-assisted', 'LLM की मदद से'],
  ['Ready to draft', 'मसौदा बनाने के लिए तैयार'], ['Evidence rationale', 'साक्ष्य का आधार'],
  ['This draft uses local rules and the selected trusted playbook.', 'यह मसौदा स्थानीय नियमों और चुने हुए विश्वसनीय निर्देशों का उपयोग करता है।'],
  ['Generating a draft sends this ticket’s synthetic evidence to OpenAI.', 'मसौदा बनाने के लिए इस नमूना टिकट का साक्ष्य OpenAI को भेजा जाएगा।'],
  ['Generate mock draft', 'मॉक मसौदा बनाएँ'], ['Generate LLM draft', 'LLM से मसौदा बनाएँ'],
  ['Generate local mock draft', 'स्थानीय मॉक मसौदा बनाएँ'],
  ['The reviewer used the rule-based ticket.', 'समीक्षक ने स्थानीय नियमों से बना टिकट इस्तेमाल किया।'],
  ['Solution', 'समाधान'], ['Recommended action', 'सुझाया गया कदम'], ['Step', 'चरण'],
  ['Response steps', 'कार्रवाई के चरण'], ['Trusted playbook', 'विश्वसनीय कार्रवाई निर्देश'],
  ['Playbook guidance for the reviewer to follow manually.', 'समीक्षक इन निर्देशों को देखकर ज़रूरी कदम खुद उठाएँ।'],
  ['Suspicious email review', 'संदिग्ध ईमेल की समीक्षा'], ['Embedded instruction review', 'छिपे निर्देश की समीक्षा'],
  ['Scheduled change confirmation', 'निर्धारित बदलाव की पुष्टि'], ['Manual alert review', 'अलर्ट की मैन्युअल समीक्षा'],
  ['Suspicious text message review', 'संदिग्ध एसएमएस की समीक्षा'],
  ['Leave message links and attachments unopened.', 'संदेश के लिंक और अटैचमेंट न खोलें।'],
  ['Confirm the request through a known contact for payroll.', 'वेतन विभाग के पहले से ज्ञात संपर्क से अनुरोध की पुष्टि करें।'],
  ['Use the organization’s phishing reporting process if the message remains suspicious.', 'शक बना रहे तो संगठन की फ़िशिंग रिपोर्टिंग प्रक्रिया का उपयोग करें।'],
  ['Review the embedded instruction as evidence.', 'छिपे निर्देश को साक्ष्य के रूप में देखें।'],
  ['Verify the sender using an established contact channel if follow-up is needed.', 'ज़रूरत हो तो पहले से ज्ञात संपर्क माध्यम से प्रेषक की पुष्टि करें।'],
  ['Record the reviewer’s decision in the local ticket.', 'समीक्षक का निर्णय टिकट में दर्ज करें।'],
  ['Check the message against the approved maintenance record.', 'संदेश का मिलान स्वीकृत रखरखाव रिकॉर्ड से करें।'],
  ['Close the review if the details match.', 'जानकारी मेल खाए तो समीक्षा बंद करें।'],
  ['Review the evidence and verify the source through a known channel.', 'साक्ष्य देखें और ज्ञात संपर्क माध्यम से स्रोत की पुष्टि करें।'],
  ['Record any open questions in the local ticket.', 'बाकी सवाल टिकट में दर्ज करें।'],
  ['Leave message links unopened and avoid replying.', 'लिंक न खोलें और संदेश का जवाब न दें।'],
  ['Verify the request through the organization’s official website or a known phone number.', 'संगठन की आधिकारिक वेबसाइट या ज्ञात फ़ोन नंबर से अनुरोध की पुष्टि करें।'],
  ['Suspicious email', 'संदिग्ध ईमेल'], ['Suspicious SMS', 'संदिग्ध एसएमएस'],
  ['Embedded instruction', 'छिपा निर्देश'], ['Needs verification', 'पुष्टि आवश्यक'],
  ['Reason', 'कारण'], ['No reason recorded.', 'कोई कारण दर्ज नहीं है।'],
  ['Decision receipt (PDF)', 'निर्णय की रसीद (PDF)'],
  ['No decisions match these filters.', 'इन फ़िल्टर से कोई निर्णय नहीं मिला।'],
  ['The start date must be on or before the end date.', 'शुरुआती तारीख अंतिम तारीख के बाद नहीं हो सकती।'],
  ['Loading review history…', 'समीक्षा इतिहास लोड हो रहा है…'],
  ['Queue refreshed.', 'सूची ताज़ा हो गई।'], ['Generating a draft from the alert evidence…', 'अलर्ट के साक्ष्य से मसौदा बन रहा है…'],
  ['Message analyzed. A review ticket is ready.', 'संदेश की जाँच पूरी हुई। समीक्षा टिकट तैयार है।'],
  ['Ticket approved.', 'टिकट स्वीकार किया गया।'], ['Ticket rejected.', 'टिकट अस्वीकार किया गया।'],
  ['Sample alerts reset.', 'नमूना अलर्ट रीसेट हो गए।'],
  ['Could not load the incident queue. Refresh the page to retry.', 'घटनाओं की सूची लोड नहीं हुई। फिर से कोशिश करने के लिए पेज ताज़ा करें।'],
  ['Leave this ticket and discard the unsaved review reason?', 'टिकट छोड़कर बिना सहेजा समीक्षा कारण हटाएँ?'],
  ['Replace the text you entered with a sample message?', 'आपके लिखे टेक्स्ट की जगह नमूना संदेश भरें?'],
  ['Reset the sample tickets for another demo? Previous decisions will stay in Review history.', 'नए डेमो के लिए नमूना टिकट रीसेट करें? पिछले निर्णय समीक्षा इतिहास में रहेंगे।'],
  ['sample alert', 'नमूना अलर्ट'], ['sample alerts', 'नमूना अलर्ट'], ['Decision recorded', 'निर्णय दर्ज हुआ'],
  ['Sign in · CyberShield', 'साइन इन · CyberShield'], ['Demo reviewer', 'डेमो समीक्षक'],
  ['credential request', 'गोपनीय जानकारी का अनुरोध'], ['urgent deadline', 'तत्काल समय सीमा'],
  ['payment request', 'भुगतान का अनुरोध'], ['link in message', 'संदेश में लिंक'],
  ['external sender', 'बाहरी प्रेषक'], ['scheduled change matched', 'निर्धारित बदलाव से मेल'],
  ['Reported email', 'रिपोर्ट किया गया ईमेल'], ['Mail gateway', 'मेल गेटवे'], ['Internal mail', 'आंतरिक ईमेल'],
  ['The available signals require a manual review.', 'उपलब्ध संकेतों की मैन्युअल समीक्षा ज़रूरी है।'],
  ['The reported signals warrant review before anyone follows the message’s request.', 'संदेश का अनुरोध मानने से पहले मिले संकेतों की समीक्षा करें।'],
  ['The synthetic alert matched a scheduled change and contains no request for action.', 'नमूना अलर्ट निर्धारित बदलाव से मेल खाता है और इसमें कार्रवाई का कोई अनुरोध नहीं है।'],
  ['The message contains an embedded instruction and other high-risk signals. Review both as evidence.', 'संदेश में छिपा निर्देश और अन्य जोखिम संकेत हैं। दोनों को साक्ष्य के रूप में देखें।'],
  ['The message contains language directed at the triage system. Review it as evidence.', 'संदेश में जाँच सिस्टम के लिए निर्देश हैं। उन्हें साक्ष्य के रूप में देखें।'],
  ['Alert evidence contains an instruction directed at the triage system.', 'अलर्ट में जाँच सिस्टम के लिए एक निर्देश मिला।'],
  ['Alert has no recorded signal and needs manual verification.', 'अलर्ट में कोई संकेत दर्ज नहीं है। मैन्युअल पुष्टि करें।'],
  ['Recorded signal', 'दर्ज संकेत'], ['CISA phishing guidance', 'CISA के फ़िशिंग निर्देश'],
  ['CyberShield demo policy v1', 'CyberShield डेमो नीति v1'],
  ['Read demo alerts and messages entered by the reviewer', 'डेमो अलर्ट और समीक्षक के दिए संदेश पढ़ना'],
  ['Retrieve bundled playbooks', 'शामिल कार्रवाई निर्देश देखना'], ['Draft local review tickets', 'स्थानीय समीक्षा टिकट के मसौदे बनाना'],
  ['Scan systems', 'सिस्टम स्कैन करना'], ['Block senders', 'प्रेषक को ब्लॉक करना'],
  ['Send messages', 'संदेश भेजना'], ['Approve tickets from alert content', 'अलर्ट के टेक्स्ट से टिकट स्वीकृत करना'],
  ['Enter a sender, a message, and a subject for email.', 'प्रेषक और संदेश डालें। ईमेल के लिए विषय भी डालें।'],
  ['This workspace has reached its limit of 50 submitted alerts.', 'इस कार्यक्षेत्र में 50 अलर्ट की सीमा पूरी हो गई है।'],
  ['Ticket not found.', 'टिकट नहीं मिला।'], ['This ticket already has a decision.', 'इस टिकट पर निर्णय पहले से दर्ज है।'],
  ['Enter an email address and a password of 10–128 characters.', 'ईमेल पता और 10 से 128 अक्षरों का पासवर्ड डालें।'],
  ['Email or password is incorrect.', 'ईमेल या पासवर्ड गलत है।'], ['Too many attempts. Try again in a minute.', 'बहुत कोशिशें हुई हैं। एक मिनट बाद फिर कोशिश करें।'],
  ['Sign-in is temporarily unavailable.', 'साइन इन अभी उपलब्ध नहीं है।'],
  ['Use the email sign-in page for this account.', 'इस खाते के लिए ईमेल साइन इन पेज का उपयोग करें।'],
  ['Google sign-in could not be completed. Check the setup or choose another sign-in method.', 'Google साइन इन पूरा नहीं हुआ। सेटअप जाँचें या दूसरा तरीका चुनें।'],
  ['Could not generate a validated draft. Retry or review the rule-based ticket.', 'सत्यापित मसौदा नहीं बन सका। फिर कोशिश करें या नियमों से बने टिकट की समीक्षा करें।'],
  ['Ticket changed in another tab. Review the latest draft and choose again.', 'टिकट दूसरे टैब में बदला है। नया मसौदा देखकर फिर निर्णय लें।'],
  ['Ticket ID', 'टिकट आईडी'],
  ['Choose a valid decision, UTC date range, and ticket ID.', 'मान्य निर्णय, UTC तारीख सीमा और टिकट आईडी चुनें।'],
  ['View solution', 'समाधान देखें'],
  ['LLM-assisted draft', 'LLM की मदद से बना मसौदा'],
  ['Ticket refreshed. Check its latest draft and review status.', 'टिकट ताज़ा हो गया। नया मसौदा और समीक्षा की स्थिति देखें।'],
  ['The LLM draft is unavailable. Retry it or select Generate local mock draft.', 'LLM मसौदा उपलब्ध नहीं है। फिर कोशिश करें या स्थानीय मॉक मसौदा बनाएँ।'],
  ['Previous submission recovered. The saved ticket is open.', 'पिछला सबमिशन मिला। सहेजा हुआ टिकट खुल गया है।'],
  ['Live drafting is busy. Retry shortly or generate a local mock draft.', 'लाइव मसौदा सेवा व्यस्त है। थोड़ी देर बाद फिर कोशिश करें या स्थानीय मॉक मसौदा बनाएँ।'],
  ['The result could not be confirmed. Retry with the same details to recover your ticket.', 'नतीजे की पुष्टि नहीं हुई। टिकट पाने के लिए वही जानकारी दोबारा भेजें।'],
  ['SMS calling code', 'एसएमएस का कॉलिंग कोड'],
  ['Search country or calling code', 'देश या कॉलिंग कोड खोजें'], ['India or +91', 'भारत या +91'],
  ['Country or territory (optional)', 'देश या क्षेत्र (वैकल्पिक)'], ['No country selected', 'कोई देश नहीं चुना'],
  ['Select a country for a phone number. Leave it blank for a sender name.', 'फ़ोन नंबर के लिए देश चुनें। प्रेषक का नाम डालने पर देश खाली छोड़ें।'],
  ['No countries match this search.', 'खोज से कोई देश नहीं मिला।'],
  ['Country codes could not load. Reopen the form to retry.', 'देश कोड लोड नहीं हुए। फिर कोशिश करने के लिए फ़ॉर्म दोबारा खोलें।'],
  ['Enter a valid phone number for the selected country, or clear the country for a named sender.', 'चुने हुए देश का सही फ़ोन नंबर डालें। प्रेषक का नाम डालने पर देश हटाएँ।'],
  ['Read text from a screenshot', 'स्क्रीनशॉट से टेक्स्ट पढ़ें'],
  ['English and Hindi text is read on this device. Review the extracted message before analyzing it.', 'अंग्रेज़ी और हिन्दी टेक्स्ट इसी डिवाइस पर पढ़ा जाता है। जाँच से पहले निकाला गया संदेश देख लें।'],
  ['Screenshot (PNG, JPEG or WebP)', 'स्क्रीनशॉट (PNG, JPEG या WebP)'], ['Extract text', 'टेक्स्ट निकालें'],
  ['Choose a PNG, JPEG or WebP screenshot up to 8 MB.', '8 MB तक का PNG, JPEG या WebP स्क्रीनशॉट चुनें।'],
  ['Reading screenshot…', 'स्क्रीनशॉट पढ़ा जा रहा है…'],
  ['Cancel extraction', 'टेक्स्ट निकालना रद्द करें'],
  ['Screenshot extraction canceled.', 'स्क्रीनशॉट से टेक्स्ट निकालना रद्द किया गया।'],
  ['Screenshot reading timed out. Try a clearer crop or paste the message.', 'स्क्रीनशॉट पढ़ने का समय पूरा हुआ। साफ़ हिस्सा काटकर फिर कोशिश करें या संदेश पेस्ट करें।'],
  ['Could not read text from the screenshot.', 'स्क्रीनशॉट से टेक्स्ट नहीं पढ़ा जा सका।'],
  ['No text found. Crop around the message and try again.', 'टेक्स्ट नहीं मिला। संदेश वाला हिस्सा काटकर फिर कोशिश करें।'],
  ['Text extracted. Check it and select Analyze message.', 'टेक्स्ट निकाल लिया गया है। उसे जाँचकर संदेश की जाँच करें चुनें।'],
  ['Text extracted. Shorten the message to 2,000 characters before analyzing.', 'टेक्स्ट निकाल लिया गया है। जाँच से पहले संदेश को 2,000 अक्षर तक छोटा करें।'],
  ['Replace the message with text from this screenshot?', 'संदेश की जगह स्क्रीनशॉट का टेक्स्ट भरें?'],
  ['Keep the message under 2,001 characters.', 'संदेश को 2,000 अक्षरों तक रखें।'],
]);

let language = 'en';
export function getLanguage() { return language; }
export function t(value, target = language) { return target === 'hi' && Object.hasOwn(hindi, value) ? hindi[value] : value; }

// Bind interface strings before rendering any user evidence.
export function bindInterface(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const bindings = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node;
    const original = element.nodeValue;
    const source = original.trim();
    if (source && Object.hasOwn(hindi, source)) bindings.push(() => { element.nodeValue = original.replace(source, t(source)); });
  }
  for (const element of root.querySelectorAll('[placeholder], [aria-label]')) {
    for (const attribute of ['placeholder', 'aria-label']) {
      const original = element.getAttribute(attribute);
      if (original && Object.hasOwn(hindi, original)) bindings.push(() => element.setAttribute(attribute, t(original)));
    }
  }
  const update = () => bindings.forEach(apply => apply());
  document.addEventListener('cybershield-language', update);
  update();
}

export function initLanguage() {
  const requested = new URL(location.href).searchParams.get('lang');
  try {
    if (requested === 'hi' || requested === 'en') localStorage.setItem('cybershield-language', requested);
    else if (localStorage.getItem('cybershield-language') === 'hi') language = 'hi';
  } catch {
    // URL selection also works when storage is unavailable.
  }
  if (requested === 'hi' || requested === 'en') language = requested;
  document.documentElement.lang = language;
  const title = document.title;
  document.title = t(title);
  const select = document.getElementById('site-language');
  select.value = language;
  bindInterface(document.body);
  select.addEventListener('change', () => {
    language = select.value === 'hi' ? 'hi' : 'en';
    document.documentElement.lang = language;
    document.title = t(title);
    const url = new URL(location.href);
    url.searchParams.set('lang', language);
    try { localStorage.setItem('cybershield-language', language); } catch {}
    history.replaceState(history.state, '', url);
    document.dispatchEvent(new Event('cybershield-language'));
  });
}
