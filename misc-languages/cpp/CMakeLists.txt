cmake_minimum_required(VERSION 3.20)
project(stopwatch_sort LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(stopwatch_sort INTERFACE)
target_include_directories(stopwatch_sort INTERFACE ${CMAKE_CURRENT_SOURCE_DIR})
