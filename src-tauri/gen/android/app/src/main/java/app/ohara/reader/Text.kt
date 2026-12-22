package app.ohara.reader

import java.util.Locale

/** Native text follows the phone language. */
fun tr(es: String, en: String) = if (Locale.getDefault().language == "es") es else en
