/*
 * iris.js: the 100 versicolor and virginica flowers of Fisher's iris data, as columns
 * [sepal length, sepal width, petal length, petal width, class] in centimetres, class 0 = Iris versicolor
 * (rows 1-50), 1 = Iris virginica (rows 51-100). Setosa is left out on purpose: it is separable from the other
 * two by a single threshold, and versicolor against virginica is the part of the data that is a real task.
 *
 * Source. Measured by Edgar Anderson on irises of the Gaspe Peninsula and published, with a linear discriminant,
 * in R. A. Fisher, "The use of multiple measurements in taxonomic problems", Annals of Eugenics 7(2): 179-188
 * (1936), doi:10.1111/j.1469-1809.1936.tb02137.x. These values are the ones in R's built-in `iris`; they agree,
 * row for row, with scikit-learn's iris.csv, seaborn's, and the UCI copy distributed with SciPy's tests (the UCI copy
 * differs from the others only in two SETOSA rows, 35 and 38, which this file does not contain). Their class means
 * (5.936, 2.770, 4.260, 1.326 and 6.588, 2.974, 5.552, 2.026) are the published ones; iris.test.mjs checks them.
 * Public-domain measurements; the table is a record of facts, not a creative work.
 */
(function (root) {
  var data = {
    source: 'Fisher, R. A. (1936). The use of multiple measurements in taxonomic problems. Annals of Eugenics 7(2), 179-188.',
    columns: ['sepal length', 'sepal width', 'petal length', 'petal width', 'class (0 versicolor, 1 virginica)'],
    rows: [
    [7,3.2,4.7,1.4,0],[6.4,3.2,4.5,1.5,0],[6.9,3.1,4.9,1.5,0],[5.5,2.3,4,1.3,0],[6.5,2.8,4.6,1.5,0],
    [5.7,2.8,4.5,1.3,0],[6.3,3.3,4.7,1.6,0],[4.9,2.4,3.3,1,0],[6.6,2.9,4.6,1.3,0],[5.2,2.7,3.9,1.4,0],
    [5,2,3.5,1,0],[5.9,3,4.2,1.5,0],[6,2.2,4,1,0],[6.1,2.9,4.7,1.4,0],[5.6,2.9,3.6,1.3,0],
    [6.7,3.1,4.4,1.4,0],[5.6,3,4.5,1.5,0],[5.8,2.7,4.1,1,0],[6.2,2.2,4.5,1.5,0],[5.6,2.5,3.9,1.1,0],
    [5.9,3.2,4.8,1.8,0],[6.1,2.8,4,1.3,0],[6.3,2.5,4.9,1.5,0],[6.1,2.8,4.7,1.2,0],[6.4,2.9,4.3,1.3,0],
    [6.6,3,4.4,1.4,0],[6.8,2.8,4.8,1.4,0],[6.7,3,5,1.7,0],[6,2.9,4.5,1.5,0],[5.7,2.6,3.5,1,0],
    [5.5,2.4,3.8,1.1,0],[5.5,2.4,3.7,1,0],[5.8,2.7,3.9,1.2,0],[6,2.7,5.1,1.6,0],[5.4,3,4.5,1.5,0],
    [6,3.4,4.5,1.6,0],[6.7,3.1,4.7,1.5,0],[6.3,2.3,4.4,1.3,0],[5.6,3,4.1,1.3,0],[5.5,2.5,4,1.3,0],
    [5.5,2.6,4.4,1.2,0],[6.1,3,4.6,1.4,0],[5.8,2.6,4,1.2,0],[5,2.3,3.3,1,0],[5.6,2.7,4.2,1.3,0],
    [5.7,3,4.2,1.2,0],[5.7,2.9,4.2,1.3,0],[6.2,2.9,4.3,1.3,0],[5.1,2.5,3,1.1,0],[5.7,2.8,4.1,1.3,0],
    [6.3,3.3,6,2.5,1],[5.8,2.7,5.1,1.9,1],[7.1,3,5.9,2.1,1],[6.3,2.9,5.6,1.8,1],[6.5,3,5.8,2.2,1],
    [7.6,3,6.6,2.1,1],[4.9,2.5,4.5,1.7,1],[7.3,2.9,6.3,1.8,1],[6.7,2.5,5.8,1.8,1],[7.2,3.6,6.1,2.5,1],
    [6.5,3.2,5.1,2,1],[6.4,2.7,5.3,1.9,1],[6.8,3,5.5,2.1,1],[5.7,2.5,5,2,1],[5.8,2.8,5.1,2.4,1],
    [6.4,3.2,5.3,2.3,1],[6.5,3,5.5,1.8,1],[7.7,3.8,6.7,2.2,1],[7.7,2.6,6.9,2.3,1],[6,2.2,5,1.5,1],
    [6.9,3.2,5.7,2.3,1],[5.6,2.8,4.9,2,1],[7.7,2.8,6.7,2,1],[6.3,2.7,4.9,1.8,1],[6.7,3.3,5.7,2.1,1],
    [7.2,3.2,6,1.8,1],[6.2,2.8,4.8,1.8,1],[6.1,3,4.9,1.8,1],[6.4,2.8,5.6,2.1,1],[7.2,3,5.8,1.6,1],
    [7.4,2.8,6.1,1.9,1],[7.9,3.8,6.4,2,1],[6.4,2.8,5.6,2.2,1],[6.3,2.8,5.1,1.5,1],[6.1,2.6,5.6,1.4,1],
    [7.7,3,6.1,2.3,1],[6.3,3.4,5.6,2.4,1],[6.4,3.1,5.5,1.8,1],[6,3,4.8,1.8,1],[6.9,3.1,5.4,2.1,1],
    [6.7,3.1,5.6,2.4,1],[6.9,3.1,5.1,2.3,1],[5.8,2.7,5.1,1.9,1],[6.8,3.2,5.9,2.3,1],[6.7,3.3,5.7,2.5,1],
    [6.7,3,5.2,2.3,1],[6.3,2.5,5,1.9,1],[6.5,3,5.2,2,1],[6.2,3.4,5.4,2.3,1],[5.9,3,5.1,1.8,1]
    ]
  };
  if (typeof module === 'object' && module.exports) module.exports = data; else root.IRIS_DATA = data;
})(typeof globalThis !== 'undefined' ? globalThis : this);
