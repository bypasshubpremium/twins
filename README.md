# twins

Find identical files and see how much space the copies take.

    npx github:bypasshubpremium/twins Pictures

    3 files of 4.0 MB each, 8.0 MB extra
      2024\beach.jpg
      backup\beach.jpg
      beach (1).jpg

    2 files of 1.1 MB each, 1.1 MB extra
      2024\city.jpg
      backup\city.jpg

    2 groups of identical files. Copies take 9.1 MB.

It only reads. It never deletes, moves or writes anything, and there is no flag that makes it. Which copy to keep is up to you.

Needs Node 20 or newer.

## Flags

    --min SIZE   ignore files smaller than this, such as 500kb or 1mb
    --all        also look inside node_modules and .git
    --json       print JSON
    -h, --help   show help

The exit code is 0 when it finished, 1 when the folder could not be read and 2 for wrong usage.

## How it works

Files are compared by size, then by a hash of the first and last 64 KB, then by a SHA-256 of the whole file, read a piece at a time. Symlinks and junctions are not followed. Hard links to one file count as one file. Empty files are skipped. A file that cannot be read, or that changes during the scan, is left out and counted.

## Tests

    npm test

## Limits

Only the content is compared, not names or dates. The space figure adds up file sizes, so compressed, sparse or cloned files may free less than it says. Reading a file that is only online (OneDrive and the like) can make it download. Memory grows with the number of files: about 270 MB for 100,000 small ones. Tested on Windows only, not on macOS or Linux.

## License

MIT
