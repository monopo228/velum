chrome.storage.session.get('translate.panel').then(({'translate.panel': request}) => {
  chrome.storage.session.remove('translate.panel');
  if (request) velaTranslate.open(request, true);
  else window.close();
});
