// Plays the message scan once. Without JavaScript, or with reduced motion, the finished state is already on the page.
(function () {
  var box = document.getElementById('inbox');
  if (!box || !box.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var rows = [].slice.call(box.querySelectorAll('.sms')), sum = document.getElementById('sum'), beam = box.querySelector('.beam');
  var last = rows[rows.length - 1], length = 3200, total = 0;
  box.classList.add('playing');
  sum.textContent = '₹0';
  var end = last.offsetTop + last.offsetHeight;
  beam.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(' + end + 'px)', opacity: 1, offset: .96 }, { transform: 'translateY(' + end + 'px)', opacity: 0 }], { duration: length, delay: 500 });
  rows.forEach(function (row) {
    setTimeout(function () {
      row.classList.add('seen');
      var m = row.querySelector('mark');
      if (m) { total += +m.textContent.slice(1); sum.textContent = '₹' + total.toLocaleString('en-IN'); }
    }, 500 + length * .96 * (row.offsetTop + row.offsetHeight / 2) / end);
  });
})();
