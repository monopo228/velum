// Part of Vela.

#ifndef VELA_SELECTION_RECOGNIZER_H_
#define VELA_SELECTION_RECOGNIZER_H_

#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/time/time.h"
#include "url/gurl.h"

namespace vela::selection {

// What the selected text is. Only one kind is ever offered.
enum class Kind {
  kMoney,
  kUnit,
  kMath,
  kTime,
  kPhone,
  kEmail,
  kPlace,
  kAddress,
  kScript,
};

// What is known about the page and the user. It helps with texts that mean
// different things in different places: "1.250", "gallon", "$", "kr".
struct Context {
  Context();
  Context(const Context&);
  ~Context();

  std::string page_language;  // "en", "en-GB", empty if unknown.
  std::string host;
  std::string region = "US";  // Where the user is: "RS".
  bool metric = true;
  base::Time now;

  bool money = true;
  bool units = true;
  bool math = true;
  bool time = true;
  bool contacts = true;
  bool script = true;
};

struct Found {
  Found();
  Found(const Found&);
  Found& operator=(const Found&);
  ~Found();

  Kind kind;
  // The selection has nothing but this value, no words around it.
  bool whole = true;
  // Ready to be shown and copied. Empty for money: that needs rates.
  std::u16string text;
  // The same in a form that does not depend on the language, for tests.
  std::string plain;
  // Money: one value or both ends of a range.
  std::vector<double> amounts;
  std::string currency;
  // kEmail, kPlace and kAddress: what to write to or to look for.
  std::string target;
};

// Decides what `text` is. Everything happens here, on this computer, fast
// enough for the time while a menu opens. Nothing is better than a guess.
std::optional<Found> Recognize(std::u16string_view text,
                               const Context& context);

// "1 250,5" the way the language of the browser writes numbers, with about
// `digits` significant digits.
std::u16string ShowNumber(double value, int digits);

// An amount of money: "127,58 EUR".
std::u16string ShowMoney(double value, const std::string& currency);

// The currency of a country: "RS" -> "RSD". EUR for unknown ones.
std::string CurrencyOfRegion(std::string_view region);

// All currencies the browser knows, by code.
const std::vector<std::string>& KnownCurrencies();

}  // namespace vela::selection

#endif  // VELA_SELECTION_RECOGNIZER_H_
